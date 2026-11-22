<?php
/**
 * Deploy: sends the site repository (wp-content: theme, Runtime plugin, uploads) to GitHub.
 * Hostinger copies `main` into the staging site and `live` into the live site by itself.
 * Studio never signs in to Hostinger; it only pushes, then reads a small file on the site to see
 * that the new version arrived.
 *
 * - Every deploy writes plugins/desk-runtime/deploy.json ({id, time}) and commits it with the
 *   changes. The deploys are the commits that changed that file, so the history needs no
 *   database, and "did it arrive?" is: does the site's deploy.json show this id?
 * - Promote moves `live` forward to the version on staging (never a new build, never a force
 *   push: git refuses anything that is not a step forward).
 * - Go back undoes one deploy with a new commit, then deploys that to staging. History is never
 *   rewritten. Uploads are left alone when going back.
 * - Deleted uploads stay on the server unless that deploy says to remove them: their deletion is
 *   left out of the commit.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Deploy {

	const OPTION     = 'desk_studio_deploy';
	const MARK       = 'plugins/desk-runtime/deploy.json';
	const LIVE       = 'live';
	const WARN_BYTES = 26214400; // 25 MB: said before sending.
	const MAX_BYTES  = 99614720; // 95 MB: GitHub refuses files over 100 MB.

	/** Top folder -> group key and label, in the order they are listed. */
	const GROUPS = array(
		'themes/desk-theme/'    => array( 'theme', 'Theme' ),
		'plugins/desk-runtime/' => array( 'runtime', 'Runtime plugin' ),
		'desk-content/'         => array( 'content', 'Content' ),
		'uploads/'              => array( 'uploads', 'Uploads' ),
	);

	/**
	 * Settings > Deploy switches: what a deploy sends. All on except uploads (Victor).
	 * Pages, posts and items are written into desk-content/ and read in by Runtime on the server.
	 */
	const SENDS = array(
		'theme'   => true,
		'runtime' => true,
		'pages'   => true,
		'posts'   => true,
		'items'   => true,
		'uploads' => false,
	);

	private $git;
	private $compiler;
	private $content;
	private $branch;
	private $labels = array();
	private $used   = array(); // uploads/... the theme and content use (sent even with Uploads off)

	public function __construct( Desk_Studio_Git $git, Desk_Studio_Compiler $compiler, Desk_Studio_Content_Export $content ) {
		$this->git      = $git;
		$this->compiler = $compiler;
		$this->content  = $content;
	}

	// ---- Settings (this laptop only: a WordPress option, not a file in the repo) ----

	public function settings() {
		$saved = get_option( self::OPTION, array() );
		$saved = is_array( $saved ) ? $saved : array();

		// Addresses saved before site_root() existed (an admin page pasted) still work.
		foreach ( array( 'stagingUrl', 'liveUrl' ) as $key ) {
			if ( ! empty( $saved[ $key ] ) ) {
				$saved[ $key ] = self::site_root( $saved[ $key ] );
			}
		}

		$sends = isset( $saved['sends'] ) && is_array( $saved['sends'] ) ? $saved['sends'] : array();

		return array(
			'stagingUrl' => (string) ( $saved['stagingUrl'] ?? '' ),
			'liveUrl'    => (string) ( $saved['liveUrl'] ?? '' ),
			'liveOn'     => ! empty( $saved['liveOn'] ),
			'sends'      => array_map( 'boolval', array_merge( self::SENDS, array_intersect_key( $sends, self::SENDS ) ) ),
		);
	}

	/** What the browser sees (the same: nothing secret is stored). */
	public function public_settings() {
		return $this->settings();
	}

	/**
	 * @return array|WP_Error The saved settings.
	 */
	public function save_settings( $input ) {
		$values = $this->settings();

		if ( isset( $input['sends'] ) && is_array( $input['sends'] ) ) {
			foreach ( self::SENDS as $key => $default ) {
				if ( array_key_exists( $key, $input['sends'] ) ) {
					$values['sends'][ $key ] = (bool) $input['sends'][ $key ];
				}
			}
		}

		foreach ( array( 'stagingUrl', 'liveUrl' ) as $key ) {
			if ( isset( $input[ $key ] ) ) {
				$url = $this->clean_url( (string) $input[ $key ] );

				if ( is_wp_error( $url ) ) {
					return $url;
				}

				$values[ $key ] = $url;
			}
		}

		if ( isset( $input['liveOn'] ) ) {
			$values['liveOn'] = (bool) $input['liveOn'];
		}

		if ( $values['liveOn'] && ! $values['liveUrl'] ) {
			return new WP_Error( 'desk_deploy', 'Enter the live site address first.', array( 'status' => 400 ) );
		}

		if ( $values['liveUrl'] && $values['liveUrl'] === $values['stagingUrl'] ) {
			return new WP_Error( 'desk_deploy', 'Staging and live need different addresses.', array( 'status' => 400 ) );
		}

		update_option( self::OPTION, $values, false );

		return $this->public_settings();
	}

	/**
	 * The site's own address from whatever was pasted: an admin page, a post, a query or a
	 * trailing slash are cut off ("…/wp-admin/index.php" -> "…").
	 */
	public static function site_root( $url ) {
		$url = preg_replace( '#[?\#].*$#', '', (string) $url );
		$url = preg_replace( '#/(wp-admin|wp-login\.php|wp-content|wp-json|wp-includes|index\.php)(/.*)?$#i', '', $url );

		return untrailingslashit( $url );
	}

	private function clean_url( $url ) {
		$url = trim( $url );

		if ( '' === $url ) {
			return '';
		}

		if ( ! preg_match( '#^https?://#i', $url ) ) {
			$url = 'https://' . $url;
		}

		$url  = self::site_root( esc_url_raw( $url ) );
		$host = (string) wp_parse_url( $url, PHP_URL_HOST );

		if ( ! $host || preg_match( '/(^|\.)(local|test|localhost)$/', $host ) ) {
			return new WP_Error( 'desk_deploy', 'That is not an address on the internet: ' . $url, array( 'status' => 400 ) );
		}

		return $url;
	}

	// ---- What is where ----

	/** What the site repository tracks: only what Studio builds (the same allow-list everywhere). */
	const GITIGNORE = "# Allow-list: track only what we built. Everything else stays out of Git.\n/*\n!/.gitignore\n!/themes/\n/themes/*\n!/themes/desk-theme/\n!/plugins/\n/plugins/*\n!/plugins/desk-runtime/\n# Uploads deploy too, only Studio's own folder (uploads made on a server stay safe): images in theme files point at them.\n!/uploads/\n/uploads/*\n!/uploads/desk/\n# Content from Studio (pages, posts, Content hub items, Media Library entries); Runtime reads it in.\n!/desk-content/\n";

	/**
	 * Settings > Deploy: point this site folder at a GitHub repository (owner/name or its address).
	 * A folder without Git gets it first (branch main, the allow-list .gitignore). The repository
	 * must exist on GitHub and be reachable with this laptop's sign-in.
	 *
	 * @return array|WP_Error Like check_github().
	 */
	public function set_repo( $input ) {
		$input = trim( (string) $input );

		if ( ! preg_match( '#^(?:https?://(?:[^@/]+@)?github\.com/|git@github\.com:)?([\w.-]+)/([\w.-]+?)(?:\.git)?/?$#i', $input, $match ) ) {
			return $this->error( 'Type the repository as owner/name, e.g. your-account/your-site.' );
		}

		$url = 'https://github.com/' . $match[1] . '/' . $match[2] . '.git';

		// Reachable with this laptop's GitHub sign-in? (Create it on GitHub first: empty and private.)
		$reach = $this->git->run( array( 'ls-remote', '--heads', $url ), 30 );

		if ( 0 !== $reach['code'] ) {
			return $this->error( 'GitHub has no repository ' . $match[1] . '/' . $match[2] . ' that this laptop can reach. Create it on GitHub first (private, empty), then Check again.', 404 );
		}

		if ( ! is_dir( $this->git->dir() . '/.git' ) ) {
			$init = $this->git->must( array( 'init', '-q', '-b', 'main' ) );

			if ( is_wp_error( $init ) ) {
				return $init;
			}

			if ( ! is_file( $this->git->dir() . '/.gitignore' ) ) {
				file_put_contents( $this->git->dir() . '/.gitignore', self::GITIGNORE );
			}
		}

		$has_origin = 0 === $this->git->run( array( 'remote', 'get-url', 'origin' ) )['code'];
		$set        = $this->git->must( $has_origin ? array( 'remote', 'set-url', 'origin', $url ) : array( 'remote', 'add', 'origin', $url ) );

		if ( is_wp_error( $set ) ) {
			return $set;
		}

		$this->git->run( array( 'fetch', '--quiet', 'origin' ), 60 );

		return $this->check_github();
	}

	/** The repository on GitHub, as owner/name. */
	public function repo() {
		$url = trim( (string) $this->git->run( array( 'remote', 'get-url', 'origin' ) )['out'] );

		return preg_match( '#github\.com[:/]([^/]+/[^/]+?)(\.git)?$#', $url, $match ) ? $match[1] : $url;
	}

	public function branch() {
		if ( null === $this->branch ) {
			// symbolic-ref also answers in a new repository with no commit yet.
			$this->branch = trim( (string) $this->git->run( array( 'symbolic-ref', '--short', 'HEAD' ) )['out'] );
		}

		return $this->branch;
	}

	/** Settings > Deploy "Check connection": can this laptop reach the repository on GitHub? */
	public function check_github() {
		if ( ! is_dir( $this->git->dir() . '/.git' ) ) {
			return new WP_Error( 'desk_deploy', 'This site folder has no Git yet. Type the repository (owner/name) and press Check to set it up.', array( 'status' => 409 ) );
		}

		$result = $this->git->run( array( 'ls-remote', '--heads', 'origin' ), 30 );

		if ( 0 !== $result['code'] ) {
			return new WP_Error( 'desk_deploy', 'GitHub did not answer: ' . trim( $result['err'] ), array( 'status' => 502 ) );
		}

		return array(
			'repo'   => $this->repo(),
			'branch' => $this->branch(),
			'live'   => false !== strpos( $result['out'], 'refs/heads/' . self::LIVE ),
		);
	}

	/**
	 * Reads deploy.json on a site (staging or live).
	 *
	 * @return array { reached: bool, id, time, error, expected, match }
	 */
	public function check( $target ) {
		$settings = $this->settings();
		$url      = 'live' === $target ? $settings['liveUrl'] : $settings['stagingUrl'];
		$ref      = 'live' === $target ? 'origin/' . self::LIVE : 'origin/' . $this->branch();
		$expected = $this->mark_at( $ref );
		$found    = $url ? $this->read_mark( $url ) : array( 'error' => 'No address set.' );

		return array(
			'target'   => $target,
			'url'      => $url,
			'reached'  => empty( $found['error'] ),
			'id'       => $found['id'] ?? '',
			'time'     => $found['time'] ?? '',
			'error'    => $found['error'] ?? '',
			'expected' => $expected['id'] ?? '',
			'match'    => ! empty( $found['id'] ) && ! empty( $expected['id'] ) && $found['id'] === $expected['id'],
		);
	}

	/** Settings > Deploy "Check": does the address answer, and has a Studio deploy reached it? */
	public function check_site( $url ) {
		$url = $this->clean_url( (string) $url );

		if ( is_wp_error( $url ) || ! $url ) {
			return is_wp_error( $url ) ? $url : new WP_Error( 'desk_deploy', 'Enter an address.', array( 'status' => 400 ) );
		}

		$response = wp_remote_get( $url . '/', array( 'timeout' => 12, 'redirection' => 3 ) );

		if ( is_wp_error( $response ) ) {
			return new WP_Error( 'desk_deploy', 'The site did not answer: ' . $response->get_error_message(), array( 'status' => 502 ) );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$mark = $this->read_mark( $url );

		return array(
			'code'     => $code,
			'answers'  => $code >= 200 && $code < 400,
			'deployed' => empty( $mark['error'] ) ? $mark : null,
		);
	}

	private function read_mark( $url ) {
		$response = wp_remote_get(
			$url . '/wp-content/' . self::MARK . '?ds=' . time(),
			array(
				'timeout' => 10,
				'headers' => array( 'Cache-Control' => 'no-cache' ),
			)
		);

		if ( is_wp_error( $response ) ) {
			return array( 'error' => $response->get_error_message() );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$data = json_decode( (string) wp_remote_retrieve_body( $response ), true );

		if ( 200 !== $code || ! is_array( $data ) || empty( $data['id'] ) ) {
			return array( 'error' => 404 === $code ? 'No Studio deploy has reached it yet.' : 'Answered ' . $code . '.' );
		}

		return array(
			'id'   => (string) $data['id'],
			'time' => (string) ( $data['time'] ?? '' ),
		);
	}

	/** deploy.json as it is in a commit or branch. */
	private function mark_at( $ref ) {
		$result = $this->git->run( array( 'show', $ref . ':' . self::MARK ) );
		$data   = 0 === $result['code'] ? json_decode( $result['out'], true ) : null;

		return is_array( $data ) ? $data : array();
	}

	private function ref_exists( $ref ) {
		return 0 === $this->git->run( array( 'rev-parse', '--verify', '--quiet', $ref ) )['code'];
	}

	// ---- Review: what the next deploy sends, and whether it can go ----

	/** Files that differ from the last commit, grouped. Deleted uploads are listed on their own. */
	public function changes() {
		$out = $this->git->must( array( 'status', '--porcelain=v1', '-z', '--untracked-files=all' ) );

		if ( is_wp_error( $out ) ) {
			return $out;
		}

		$items = explode( "\0", rtrim( $out, "\0" ) );
		$files = array();
		$count = count( $items );

		for ( $i = 0; $i < $count; $i++ ) {
			$entry = $items[ $i ];

			if ( strlen( $entry ) < 4 ) {
				continue;
			}

			$xy   = substr( $entry, 0, 2 );
			$path = substr( $entry, 3 );

			// A rename or copy: the old name follows as the next item.
			if ( 'R' === $xy[0] || 'C' === $xy[0] ) {
				$i++;
			}

			// Studio writes this file itself on every deploy.
			if ( self::MARK === $path ) {
				continue;
			}

			if ( '??' === $xy ) {
				$state = 'A';
			} elseif ( false !== strpos( $xy, 'D' ) ) {
				$state = 'D';
			} elseif ( false !== strpos( $xy, 'A' ) ) {
				$state = 'A';
			} else {
				$state = 'M';
			}

			$full  = $this->git->dir() . '/' . $path;
			$entry = array(
				'path'  => $path,
				'state' => $state,
				'size'  => 'D' !== $state && is_file( $full ) ? (int) filesize( $full ) : 0,
				'group' => $this->group_of( $path ),
				'held'  => ! $this->sends_path( $path, $state ),
			);

			if ( isset( $this->labels[ $path ] ) ) {
				$entry['label'] = $this->labels[ $path ]['label'];
				$entry['title'] = $this->labels[ $path ]['title'];
			}

			$files[] = $entry;
		}

		return $files;
	}

	/**
	 * Does a deploy send this path, by the Settings > Deploy switches? A deleted upload is never
	 * held by the Uploads switch: the panel's "also remove deleted uploads" tick decides for it.
	 */
	private function sends_path( $path, $state = 'M' ) {
		$sends = $this->settings()['sends'];

		if ( self::MARK === $path ) {
			return true;
		}

		if ( 0 === strpos( $path, 'themes/desk-theme/' ) ) {
			return $sends['theme'];
		}

		if ( 0 === strpos( $path, 'plugins/desk-runtime/' ) ) {
			return $sends['runtime'];
		}

		// Uploads off: only the images the theme and content use go (a server never shows a broken one).
		if ( 0 === strpos( $path, 'uploads/' ) ) {
			return 'D' === $state || $sends['uploads'] || isset( $this->used[ $path ] );
		}

		if ( preg_match( '#^desk-content/([^/]+)/#', $path, $match ) ) {
			if ( 'page' === $match[1] ) {
				return $sends['pages'];
			}

			if ( 'post' === $match[1] ) {
				return $sends['posts'];
			}

			// Image entries go with any content; Runtime skips files the server does not have.
			return 'media' === $match[1] ? ( $sends['pages'] || $sends['posts'] || $sends['items'] ) : $sends['items'];
		}

		return true;
	}

	/** Writes the content files for the kinds switched on (before listing or sending). */
	private function export_content() {
		$sends        = $this->settings()['sends'];
		$this->labels = $this->content->export(
			array(
				'pages' => $sends['pages'],
				'posts' => $sends['posts'],
				'items' => $sends['items'],
			)
		);
		$this->used   = $sends['uploads'] ? array() : array_flip( ( new Desk_Studio_Used_Uploads() )->paths( $sends ) );
	}

	private function group_of( $path ) {
		foreach ( self::GROUPS as $prefix => $group ) {
			if ( 0 === strpos( $path, $prefix ) ) {
				return $group[0];
			}
		}

		return 'other';
	}

	/** Commits made on this laptop (VS Code) that GitHub does not have yet. */
	private function unpushed() {
		$ref = 'origin/' . $this->branch();

		if ( ! $this->ref_exists( $ref ) ) {
			return array();
		}

		$out  = (string) $this->git->run( array( 'log', '--format=%h%x1f%s', $ref . '..HEAD' ) )['out'];
		$list = array();

		foreach ( array_filter( explode( "\n", trim( $out ) ) ) as $line ) {
			list( $sha, $subject ) = array_pad( explode( "\x1f", $line, 2 ), 2, '' );
			$list[]                = array(
				'sha'     => $sha,
				'subject' => $subject,
			);
		}

		return $list;
	}

	/**
	 * The checks before anything is sent, the files, and the state of staging and live.
	 * Fetches from GitHub first, so "behind" and the live branch are current.
	 */
	public function review() {
		set_time_limit( 120 );

		$checks   = array();
		$settings = $this->settings();
		$branch   = $this->branch();

		if ( 'main' !== $branch ) {
			$checks[] = $this->check_row( 'branch', false, 'On branch main', 'This repository is on "' . $branch . '". Switch to main in VS Code first.' );
		}

		$compiled = $this->compiler->compile();
		$checks[] = $this->check_row( 'styles', ! is_wp_error( $compiled ), 'Styles built, no errors', is_wp_error( $compiled ) ? $compiled->get_error_message() : '' );

		$fetch    = $this->git->run( array( 'fetch', '--quiet', '--prune', 'origin' ), 60 );
		$reached  = 0 === $fetch['code'];
		$checks[] = $this->check_row( 'github', $reached, 'GitHub reachable', $reached ? '' : trim( $fetch['err'] ) );

		if ( $reached && $this->ref_exists( 'origin/' . $branch ) ) {
			$behind = (int) trim( $this->git->run( array( 'rev-list', '--count', 'HEAD..origin/' . $branch ) )['out'] );

			if ( $behind > 0 ) {
				$checks[] = $this->check_row( 'behind', false, 'Up to date with GitHub', 'GitHub has ' . $behind . ' commit' . ( 1 === $behind ? '' : 's' ) . ' this laptop does not have. Pull in VS Code (Source Control > Sync) first.' );
			}
		}

		$this->export_content();
		$files = $this->changes();

		if ( is_wp_error( $files ) ) {
			return $files;
		}

		$lint = $this->lint( array_filter( $files, static fn( $file ) => ! $file['held'] ) );

		if ( $lint['count'] ) {
			$checks[] = $this->check_row( 'php', ! $lint['errors'], 'PHP syntax checked (' . $lint['count'] . ' file' . ( 1 === $lint['count'] ? '' : 's' ) . ')', implode( "\n", $lint['errors'] ) );
		}

		$sizes = $this->sizes( $files );

		if ( $sizes['tooBig'] ) {
			$checks[] = $this->check_row( 'size', false, 'File sizes', 'Over 95 MB (GitHub refuses files over 100 MB): ' . implode( ', ', $sizes['tooBig'] ) );
		}

		$deleted = array_values(
			array_map(
				static fn( $file ) => $file['path'],
				array_filter( $files, static fn( $file ) => 'uploads' === $file['group'] && 'D' === $file['state'] && ! $file['held'] )
			)
		);

		$unpushed = $this->unpushed();
		$sending  = array_filter( $files, static fn( $file ) => ! $file['held'] && ! ( 'uploads' === $file['group'] && 'D' === $file['state'] ) );
		$blocked  = array_filter( $checks, static fn( $check ) => ! $check['ok'] );
		$needs    = $this->needs_uploads( $files, $sending );

		return array(
			'repo'     => $this->repo(),
			'branch'   => $branch,
			'settings' => $this->public_settings(),
			'checks'   => $checks,
			'files'    => array_values( $files ),
			'deleted'  => $deleted,
			'warn'     => $sizes['warn'],
			'needs'    => $needs,
			'unpushed' => $unpushed,
			'empty'    => ! $sending && ! $deleted && ! $unpushed,
			'ready'    => ! $blocked && $settings['stagingUrl'] && ( $sending || $deleted || $unpushed ),
			'message'  => $this->suggest_message( $files, $unpushed ),
			'pipeline' => $this->pipeline(),
		);
	}

	/**
	 * Images waiting on the laptop (Uploads switched off) that a file being sent points at, e.g.
	 * a renamed or new image in a part: on the server it would show nothing.
	 */
	private function needs_uploads( array $files, array $sending ) {
		$waiting = array();

		foreach ( $files as $file ) {
			if ( 'uploads' === $file['group'] && $file['held'] && 'D' !== $file['state'] ) {
				$waiting[ substr( $file['path'], strlen( 'uploads/' ) ) ] = $file['path'];
			}
		}

		if ( ! $waiting ) {
			return array();
		}

		$found = array();

		foreach ( $sending as $file ) {
			if ( 'D' === $file['state'] || ! in_array( $file['group'], array( 'theme', 'content' ), true ) ) {
				continue;
			}

			$text = (string) @file_get_contents( $this->git->dir() . '/' . $file['path'] ); // phpcs:ignore WordPress.PHP.NoSilencedErrors

			foreach ( $waiting as $needle => $path ) {
				if ( false !== strpos( $text, $needle ) || false !== strpos( $text, str_replace( '/', '\/', $needle ) ) ) {
					$found[ $path ] = true;
				}
			}
		}

		return array_keys( $found );
	}

	private function check_row( $key, $ok, $label, $detail = '' ) {
		return array(
			'key'    => $key,
			'ok'     => (bool) $ok,
			'label'  => $label,
			'detail' => $detail,
		);
	}

	/** php -l on every added or changed PHP file. */
	private function lint( $files ) {
		$errors = array();
		$count  = 0;

		// Local runs php-cgi.exe, which answers in HTML; php.exe sits beside it.
		$cli = dirname( PHP_BINARY ) . DIRECTORY_SEPARATOR . 'php.exe';
		$php = is_file( $cli ) ? $cli : PHP_BINARY;

		foreach ( $files as $file ) {
			// Content files are data behind an exit, not code.
			if ( 'D' === $file['state'] || ! preg_match( '/\.php$/', $file['path'] ) || 'content' === $file['group'] ) {
				continue;
			}

			$count++;
			$path   = $this->git->dir() . '/' . $file['path'];
			$result = $this->git->exec( array( $php, '-n', '-l', $path ), 30 );

			if ( 0 !== $result['code'] ) {
				$message  = trim( preg_replace( '/^(PHP )?Parse error:\s*/m', '', wp_strip_all_tags( $result['out'] . "\n" . $result['err'] ) ) );
				$message  = str_replace( array( ' in ' . $path, ' in ' . str_replace( '/', '\\', $path ) ), '', strtok( $message, "\n" ) );
				$errors[] = $file['path'] . ': ' . $message;
			}
		}

		return array(
			'count'  => $count,
			'errors' => $errors,
		);
	}

	private function sizes( $files ) {
		$warn    = array();
		$too_big = array();

		foreach ( $files as $file ) {
			if ( $file['size'] > self::MAX_BYTES ) {
				$too_big[] = $file['path'];
			} elseif ( $file['size'] > self::WARN_BYTES ) {
				$warn[] = $file['path'];
			}
		}

		return array(
			'warn'   => $warn,
			'tooBig' => $too_big,
		);
	}

	/** "Theme: halo, index · Runtime: settings · 3 uploads" */
	private function suggest_message( $files, $unpushed ) {
		$names   = array();
		$uploads = 0;

		foreach ( $files as $file ) {
			if ( $file['held'] ) {
				continue;
			}

			if ( 'uploads' === $file['group'] ) {
				$uploads += 'D' === $file['state'] ? 0 : 1;
				continue;
			}

			// Content: the item's title ("Toyota Corolla"), not its file name.
			if ( 'content' === $file['group'] ) {
				if ( ! empty( $file['title'] ) && 'Image' !== ( $file['label'] ?? '' ) ) {
					$names['content'][ $file['title'] ] = true;
				}

				continue;
			}

			// main.css is the build of the SCSS: the SCSS names say it already.
			if ( preg_match( '#/main\.css$#', $file['path'] ) ) {
				continue;
			}

			$name = preg_replace( '/^_/', '', pathinfo( $file['path'], PATHINFO_FILENAME ) );
			$name = '' !== $name ? $name : basename( $file['path'] );
			$names[ $file['group'] ][ $name ] = true;
		}

		$labels = array(
			'theme'   => 'Theme',
			'runtime' => 'Runtime',
			'content' => 'Content',
			'other'   => 'Other',
		);
		$parts  = array();

		foreach ( $labels as $group => $label ) {
			if ( ! empty( $names[ $group ] ) ) {
				$list    = array_keys( $names[ $group ] );
				$more    = count( $list ) > 4 ? ' +' . ( count( $list ) - 4 ) : '';
				$parts[] = $label . ': ' . implode( ', ', array_slice( $list, 0, 4 ) ) . $more;
			}
		}

		if ( $uploads ) {
			$parts[] = $uploads . ' upload' . ( 1 === $uploads ? '' : 's' );
		}

		if ( ! $parts && $unpushed ) {
			return $unpushed[0]['subject'];
		}

		return implode( ' · ', $parts );
	}

	/**
	 * Staging and live: what each branch holds, how far live is behind, and the last deploys.
	 * Uses what the last fetch brought (no network).
	 */
	public function pipeline() {
		$settings = $this->settings();
		$main     = 'origin/' . $this->branch();
		$live     = 'origin/' . self::LIVE;
		$has_main = $this->ref_exists( $main );
		$has_live = $this->ref_exists( $live );
		$history  = array();
		$live_sha = '';

		if ( $has_live ) {
			$live_sha = trim( (string) $this->git->run( array( 'log', '-1', '--format=%H', $live, '--', self::MARK ) )['out'] );
		}

		if ( $has_main ) {
			$out     = (string) $this->git->run( array( 'log', '-n', '12', '--format=%H%x1f%h%x1f%s%x1f%ct', $main, '--', self::MARK ) )['out'];
			$on_live = false;

			foreach ( array_filter( explode( "\n", trim( $out ) ) ) as $index => $line ) {
				list( $sha, $short, $subject, $time ) = array_pad( explode( "\x1f", $line, 4 ), 4, '' );

				$on_live   = $on_live || ( $live_sha && $sha === $live_sha );
				$history[] = array(
					'sha'     => $sha,
					'short'   => $short,
					'subject' => $subject,
					'time'    => (int) $time,
					'staging' => 0 === $index,
					'live'    => $on_live,
				);
			}
		}

		$behind = 0;

		if ( $has_live && $has_main ) {
			$behind = (int) trim( (string) $this->git->run( array( 'rev-list', '--count', $live . '..' . $main, '--', self::MARK ) )['out'] );
		}

		return array(
			'staging' => array(
				'url' => $settings['stagingUrl'],
				'sha' => $has_main ? substr( trim( (string) $this->git->run( array( 'rev-parse', $main ) )['out'] ), 0, 7 ) : '',
			),
			'live'    => array(
				'on'     => (bool) $settings['liveOn'],
				'url'    => $settings['liveUrl'],
				'exists' => $has_live,
				'sha'    => $has_live ? substr( trim( (string) $this->git->run( array( 'rev-parse', $live ) )['out'] ), 0, 7 ) : '',
				'behind' => $has_live ? $behind : count( $history ),
			),
			'history' => $history,
		);
	}

	// ---- Sending ----

	/**
	 * Commits everything (deleted uploads only when $remove_deleted) with deploy.json, and pushes
	 * main. Hostinger then copies it to staging.
	 *
	 * @return array|WP_Error { sha, short, id, time }
	 */
	public function send( $message, $remove_deleted ) {
		return $this->locked( fn() => $this->send_locked( $message, $remove_deleted ) );
	}

	private function send_locked( $message, $remove_deleted ) {
		set_time_limit( 300 );

		$message = trim( preg_replace( '/\s+/', ' ', (string) $message ) );
		$branch  = $this->branch();

		if ( '' === $message ) {
			return $this->error( 'Write a message first: it names this version in the history.' );
		}

		if ( ! $this->settings()['stagingUrl'] ) {
			return $this->error( 'Set the staging address in Settings > Deploy first.' );
		}

		if ( 'main' !== $branch ) {
			return $this->error( 'This repository is on "' . $branch . '". Studio deploys main.' );
		}

		$compiled = $this->compiler->compile();

		if ( is_wp_error( $compiled ) ) {
			return $this->error( 'The styles do not build: ' . $compiled->get_error_message() );
		}

		$fetch = $this->git->run( array( 'fetch', '--quiet', 'origin' ), 60 );

		if ( 0 !== $fetch['code'] ) {
			return $this->error( 'GitHub did not answer: ' . trim( $fetch['err'] ) );
		}

		if ( $this->ref_exists( 'origin/' . $branch ) && (int) trim( $this->git->run( array( 'rev-list', '--count', 'HEAD..origin/' . $branch ) )['out'] ) > 0 ) {
			return $this->error( 'GitHub has commits this laptop does not have. Pull in VS Code first.' );
		}

		$this->export_content();
		$all = $this->changes();

		if ( is_wp_error( $all ) ) {
			return $all;
		}

		$held  = array_values( array_map( static fn( $file ) => $file['path'], array_filter( $all, static fn( $file ) => $file['held'] ) ) );
		$files = array_values( array_filter( $all, static fn( $file ) => ! $file['held'] ) );
		$lint  = $this->lint( $files );
		$sizes = $this->sizes( $files );

		if ( $lint['errors'] ) {
			return $this->error( 'PHP syntax error: ' . implode( ' / ', $lint['errors'] ) );
		}

		if ( $sizes['tooBig'] ) {
			return $this->error( 'Too big for GitHub: ' . implode( ', ', $sizes['tooBig'] ) );
		}

		if ( ! $files && ! $this->unpushed() ) {
			return $this->error( 'Nothing new to send.' );
		}

		$mark = array(
			'id'   => substr( md5( wp_generate_password( 20, false ) . microtime() ), 0, 12 ),
			'time' => gmdate( 'c' ),
		);

		if ( false === file_put_contents( $this->git->dir() . '/' . self::MARK, wp_json_encode( $mark, JSON_PRETTY_PRINT ) . "\n" ) ) {
			return $this->error( 'Could not write ' . self::MARK . '.' );
		}

		$add = $this->git->must( array( 'add', '-A' ), 120 );

		if ( is_wp_error( $add ) ) {
			return $add;
		}

		// Switched off in Settings > Deploy: left out of this commit, still waiting here.
		foreach ( array_chunk( $held, 40 ) as $chunk ) {
			$this->git->run( array_merge( array( 'reset', '-q', 'HEAD', '--' ), $chunk ) );
		}

		$keep = array();

		if ( ! $remove_deleted ) {
			$keep = array_values(
				array_map(
					static fn( $file ) => $file['path'],
					array_filter( $files, static fn( $file ) => 'uploads' === $file['group'] && 'D' === $file['state'] )
				)
			);

			// Put them back in the commit: the server keeps them.
			foreach ( array_chunk( $keep, 40 ) as $chunk ) {
				$this->git->run( array_merge( array( 'reset', '-q', 'HEAD', '--' ), $chunk ) );
			}
		}

		// The files this commit holds under the theme and the runtime: Runtime on the server removes
		// any other file there (Hostinger's deployment copies files but never deletes one).
		$listed = $this->listed_files( $mark );

		if ( is_wp_error( $listed ) ) {
			return $listed;
		}

		$commit = $this->git->must( array( 'commit', '-q', '-m', $message ), 60 );

		if ( is_wp_error( $commit ) ) {
			return $commit;
		}

		$sha  = trim( (string) $this->git->run( array( 'rev-parse', 'HEAD' ) )['out'] );
		$push = $this->git->run( array( 'push', '--quiet', 'origin', 'HEAD:refs/heads/' . $branch ), 240 );

		if ( 0 !== $push['code'] ) {
			return $this->error( 'Saved as commit ' . substr( $sha, 0, 7 ) . ' but GitHub did not take it: ' . trim( $push['err'] ) . ' Press Deploy again to send it.' );
		}

		return array(
			'sha'   => $sha,
			'short' => substr( $sha, 0, 7 ),
			'id'    => $mark['id'],
			'time'  => $mark['time'],
			'files' => count( $files ) - ( $remove_deleted ? 0 : count( $keep ) ),
		);
	}

	/**
	 * Moves `live` forward to the version on staging. Only when live is set up, the user typed
	 * "live", and staging shows that version.
	 *
	 * @return array|WP_Error { sha, short }
	 */
	/**
	 * Rewrites deploy.json with the list of files staged under the folders Runtime cleans
	 * (Desk_Deploy_Cleanup::FOLDERS), and stages it again. Read from the index: what the commit holds.
	 */
	private function listed_files( array $mark ) {
		$mark['files'] = array();

		foreach ( array( 'themes/desk-theme', 'plugins/desk-runtime' ) as $folder ) {
			$out = $this->git->must( array( '-c', 'core.quotePath=false', 'ls-files', '--cached', '--', $folder ), 60 );

			if ( is_wp_error( $out ) ) {
				return $out;
			}

			$files = array_filter( array_map( 'trim', explode( "\n", (string) $out ) ) );

			// deploy.json lists itself (it is written below, after this list).
			$mark['files'][ $folder ] = array_values( array_unique( array_merge(
				array_map( static fn( $path ) => substr( $path, strlen( $folder ) + 1 ), $files ),
				'plugins/desk-runtime' === $folder ? array( 'deploy.json' ) : array()
			) ) );
			sort( $mark['files'][ $folder ] );
		}

		if ( false === file_put_contents( $this->git->dir() . '/' . self::MARK, wp_json_encode( $mark, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) . "\n" ) ) {
			return $this->error( 'Could not write ' . self::MARK . '.' );
		}

		return $this->git->must( array( 'add', '--', self::MARK ) );
	}

	public function promote( $confirm ) {
		return $this->locked( fn() => $this->promote_locked( $confirm ) );
	}

	private function promote_locked( $confirm ) {
		set_time_limit( 180 );

		$settings = $this->settings();

		if ( ! $settings['liveOn'] || ! $settings['liveUrl'] ) {
			return $this->error( 'Live is not set up. Settings > Deploy > Live site.' );
		}

		if ( 'live' !== $confirm ) {
			return $this->error( 'Type live to confirm.' );
		}

		$fetch = $this->git->run( array( 'fetch', '--quiet', 'origin' ), 60 );

		if ( 0 !== $fetch['code'] ) {
			return $this->error( 'GitHub did not answer: ' . trim( $fetch['err'] ) );
		}

		$staging = $this->check( 'staging' );

		if ( ! $staging['match'] ) {
			return $this->error( 'Staging does not show the newest version yet (' . ( $staging['error'] ? $staging['error'] : 'it has another one' ) . '). Check staging first.' );
		}

		$main = 'origin/' . $this->branch();
		$sha  = trim( (string) $this->git->run( array( 'rev-parse', $main ) )['out'] );

		// No --force: GitHub refuses it if live is not an earlier version of main.
		$push = $this->git->run( array( 'push', '--quiet', 'origin', $sha . ':refs/heads/' . self::LIVE ), 180 );

		if ( 0 !== $push['code'] ) {
			return $this->error( 'GitHub did not move live: ' . trim( $push['err'] ) );
		}

		$this->git->run( array( 'fetch', '--quiet', 'origin' ), 60 );

		return array(
			'sha'   => $sha,
			'short' => substr( $sha, 0, 7 ),
		);
	}

	/**
	 * Undoes one deploy with a new commit (its changes reversed, uploads left alone), then deploys
	 * that to staging.
	 *
	 * @return array|WP_Error Like send().
	 */
	public function go_back( $sha ) {
		return $this->locked( fn() => $this->go_back_locked( $sha ) );
	}

	private function go_back_locked( $sha ) {
		set_time_limit( 300 );

		$history = $this->pipeline()['history'];
		$index   = null;

		foreach ( $history as $i => $item ) {
			if ( $item['sha'] === $sha ) {
				$index = $i;
			}
		}

		if ( null === $index ) {
			return $this->error( 'That deploy is not in the recent list.' );
		}

		$files = $this->changes();

		if ( is_wp_error( $files ) ) {
			return $files;
		}

		// Deleted uploads kept on the server, and anything switched off in Settings, stay local
		// changes for good; they do not count.
		$files = array_filter( $files, static fn( $file ) => ! $file['held'] && ! ( 'uploads' === $file['group'] && 'D' === $file['state'] ) );

		if ( $files || $this->unpushed() ) {
			return $this->error( 'There are changes not sent yet. Deploy them first, then go back.' );
		}

		// One deploy = everything since the deploy before it.
		$from = isset( $history[ $index + 1 ] ) ? $history[ $index + 1 ]['sha'] : $sha . '^';
		$diff = $this->git->run( array( 'diff', '--binary', $from, $sha, '--', '.', ':(exclude)' . self::MARK, ':(exclude)uploads' ), 60 );

		if ( 0 !== $diff['code'] ) {
			return $this->error( trim( $diff['err'] ) );
		}

		if ( '' === trim( $diff['out'] ) ) {
			return $this->error( 'That deploy only changed uploads. Nothing to undo (uploads stay).' );
		}

		$patch = tempnam( get_temp_dir(), 'dgp' );
		file_put_contents( $patch, $diff['out'] );
		$apply = $this->git->run( array( 'apply', '-R', '--index', $patch ), 60 );
		@unlink( $patch ); // phpcs:ignore WordPress.PHP.NoSilencedErrors

		if ( 0 !== $apply['code'] ) {
			return $this->error( 'Later deploys changed the same lines, so this one cannot be undone by itself. Ask Claude to undo it by hand.' );
		}

		$subject = $history[ $index ]['subject'];
		$message = 0 === strpos( $subject, 'Go back: ' ) ? 'Redo: ' . substr( $subject, 9 ) : 'Go back: ' . $subject;

		return $this->send_locked( $message, false );
	}

	/** One deploy action at a time. */
	private function locked( $callback ) {
		$lock = fopen( DESK_STUDIO_DIR . '.deploy-lock', 'c' ); // phpcs:ignore WordPress.WP.AlternativeFunctions

		if ( $lock && ! flock( $lock, LOCK_EX | LOCK_NB ) ) {
			fclose( $lock ); // phpcs:ignore WordPress.WP.AlternativeFunctions
			return $this->error( 'A deploy is already running.', 409 );
		}

		$result = $callback();

		if ( $lock ) {
			flock( $lock, LOCK_UN );
			fclose( $lock ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}

		return $result;
	}

	private function error( $message, $status = 400 ) {
		return new WP_Error( 'desk_deploy', $message, array( 'status' => $status ) );
	}
}
