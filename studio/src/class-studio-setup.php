<?php
/**
 * "Set up this site": the first-run screen of a site made with `desk new` (plan: docs/desk-kit.md).
 *
 * Three steps, each safe to run again:
 * 1. Design: save Studio's standard design (the starter's colors and fonts + the scale's defaults)
 *    into theme.json, design.json and _tokens.scss, and compile main.css.
 * 2. GitHub: create a private repository for the site (with the GitHub sign-in Git already keeps in
 *    Windows Credential Manager; Studio stores no token), connect wp-content to it (git init, the
 *    allow-list .gitignore, origin).
 * 3. First push: commit everything the allow-list tracks and push main.
 *
 * Hostinger is connected by hand afterwards (Settings > Deploy shows how).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Setup {

	const DISMISSED = 'desk_studio_setup_dismissed';

	private $design;
	private $compiler;
	private $deploy;
	private $git;

	public function __construct( Desk_Studio_Design $design, Desk_Studio_Compiler $compiler, Desk_Studio_Deploy $deploy, Desk_Studio_Git $git ) {
		$this->design   = $design;
		$this->compiler = $compiler;
		$this->deploy   = $deploy;
		$this->git      = $git;
	}

	/**
	 * Which steps are done.
	 *
	 * @return array { design, git, pushed, done, show, repo, name }
	 */
	public function status() {
		$design = is_file( WP_CONTENT_DIR . '/' . Desk_Studio_Design::DESIGN_JSON )
			&& is_file( get_stylesheet_directory() . '/assets/css/main.css' );
		$git    = is_dir( $this->git->dir() . '/.git' ) && 0 === $this->git->run( array( 'remote', 'get-url', 'origin' ) )['code'];
		$pushed = $git && 0 === $this->git->run( array( 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main' ) )['code'];
		$done   = $design && $git && $pushed;

		return array(
			'design' => $design,
			'git'    => $git,
			'pushed' => $pushed,
			'done'   => $done,
			'show'   => ! $done && ! get_option( self::DISMISSED ),
			'repo'   => $git ? $this->deploy->repo() : '',
			'name'   => $this->suggest_name(),
		);
	}

	/** The site's folder in Local (Local Sites\{name}\app\public\wp-content), else the site title. */
	private function suggest_name() {
		$parts = explode( '/', str_replace( '\\', '/', WP_CONTENT_DIR ) );
		$count = count( $parts );
		$name  = $count > 3 && 'app' === $parts[ $count - 3 ] ? $parts[ $count - 4 ] : get_bloginfo( 'name' );

		return sanitize_title( $name );
	}

	/** "Later": the screen stays away until the user opens it again (Settings > Deploy). */
	public function dismiss( $on ) {
		update_option( self::DISMISSED, (bool) $on, false );
		return $this->status();
	}

	/** Step 1. A design saved before is kept; only main.css is compiled again. */
	public function design() {
		if ( ! is_file( WP_CONTENT_DIR . '/' . Desk_Studio_Design::DESIGN_JSON ) ) {
			$current = $this->design->read();

			if ( is_wp_error( $current ) ) {
				return $current;
			}

			$saved = $this->design->save( $current['colors'], $current['fonts'], $current['styles'], $current['defaults'] );

			if ( is_wp_error( $saved ) ) {
				return $saved;
			}
		}

		$compiled = $this->compiler->compile();

		if ( is_wp_error( $compiled ) ) {
			return $compiled;
		}

		return $this->status();
	}

	/**
	 * Step 2: makes github.com/{you}/{name} (private) unless it exists, then connects this folder.
	 * An existing repository is used only when it is empty.
	 */
	public function github( $name ) {
		$name = trim( (string) $name );

		if ( ! preg_match( '/^[A-Za-z0-9._-]{1,100}$/', $name ) ) {
			return $this->error( 'Use letters, numbers, dots, dashes or underscores for the repository name.' );
		}

		$token = $this->token();

		if ( is_wp_error( $token ) ) {
			return $token;
		}

		$user = $this->api( $token, 'GET', '/user' );

		if ( is_wp_error( $user ) ) {
			return $user;
		}

		$full  = $user['login'] . '/' . $name;
		$found = $this->api( $token, 'GET', '/repos/' . $full );

		if ( is_wp_error( $found ) ) {
			if ( 404 !== ( $found->get_error_data()['status'] ?? 0 ) ) {
				return $found;
			}

			$made = $this->api(
				$token,
				'POST',
				'/user/repos',
				array(
					'name'        => $name,
					'private'     => true,
					'description' => 'wp-content of ' . home_url() . ', deployed by Desk Studio',
				)
			);

			if ( is_wp_error( $made ) ) {
				return $made;
			}
		} elseif ( empty( $found['private'] ) ) {
			return $this->error( 'github.com/' . $full . ' exists and is public. A site repository must be private: pick another name.' );
		} elseif ( 0 !== (int) ( $found['size'] ?? 0 ) ) {
			return $this->error( 'github.com/' . $full . ' already has files. Pick another name (or connect it in Settings > Deploy if it is this site).' );
		}

		$connected = $this->deploy->set_repo( $full );

		return is_wp_error( $connected ) ? $connected : $this->status();
	}

	/** Step 3: the first commit (everything the allow-list tracks) and push main. */
	public function push() {
		if ( ! $this->status()['git'] ) {
			return $this->error( 'Connect GitHub first.' );
		}

		$steps = array(
			array( array( 'add', '-A' ), 60 ),
			array( array( 'commit', '-q', '--allow-empty', '-m', 'First commit: ' . get_bloginfo( 'name' ) . ' set up by Desk Studio' ), 60 ),
			array( array( 'push', '-q', '-u', 'origin', 'main' ), 180 ),
		);

		// A second run (push failed before) has nothing new to commit: skip that step.
		$has_commit = 0 === $this->git->run( array( 'rev-parse', '--verify', '--quiet', 'HEAD' ) )['code'];

		foreach ( $steps as $step ) {
			if ( 'commit' === $step[0][0] && $has_commit ) {
				continue;
			}

			$result = $this->git->must( $step[0], $step[1] );

			if ( is_wp_error( $result ) ) {
				return $result;
			}
		}

		$this->git->run( array( 'fetch', '-q', 'origin' ), 60 );

		return $this->status();
	}

	/** The GitHub sign-in Git keeps (Windows Credential Manager). Never stored by Studio. */
	private function token() {
		$result = $this->git->run( array( 'credential', 'fill' ), 20, "protocol=https\nhost=github.com\n\n" );

		if ( 0 === $result['code'] && preg_match( '/^password=(.+)$/m', $result['out'], $match ) ) {
			return trim( $match[1] );
		}

		return $this->error( 'Git has no GitHub sign-in on this laptop. Push any repository from VS Code once (it asks you to sign in), then try again.', 401 );
	}

	/** One GitHub API call. Returns the decoded answer or a WP_Error with GitHub's message. */
	private function api( $token, $method, $path, $body = null ) {
		$response = wp_remote_request(
			'https://api.github.com' . $path,
			array(
				'method'  => $method,
				'timeout' => 30,
				'headers' => array(
					'Authorization'        => 'Bearer ' . $token,
					'Accept'               => 'application/vnd.github+json',
					'X-GitHub-Api-Version' => '2022-11-28',
					'User-Agent'           => 'desk-studio',
				),
				'body'    => null === $body ? null : wp_json_encode( $body ),
			)
		);

		if ( is_wp_error( $response ) ) {
			return $this->error( 'GitHub did not answer: ' . $response->get_error_message(), 502 );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$data = json_decode( (string) wp_remote_retrieve_body( $response ), true );

		if ( $code >= 300 ) {
			$message = is_array( $data ) && ! empty( $data['message'] ) ? $data['message'] : 'HTTP ' . $code;
			return $this->error( 'GitHub said: ' . $message, $code );
		}

		return is_array( $data ) ? $data : array();
	}

	private function error( $message, $status = 400 ) {
		return new WP_Error( 'desk_setup', $message, array( 'status' => $status ) );
	}

	public function routes() {
		$routes = array(
			'/setup'         => array( 'GET', fn() => $this->status() ),
			'/setup/design'  => array( 'POST', fn() => $this->design() ),
			'/setup/github'  => array( 'POST', fn( $request ) => $this->github( (string) $request->get_param( 'name' ) ) ),
			'/setup/push'    => array( 'POST', fn() => $this->push() ),
			'/setup/dismiss' => array( 'POST', fn( $request ) => $this->dismiss( (bool) $request->get_param( 'on' ) ) ),
		);

		foreach ( $routes as $path => $route ) {
			register_rest_route(
				Desk_Studio_Files::REST_NAMESPACE,
				$path,
				array(
					'methods'             => $route[0],
					'callback'            => fn( $request ) => rest_ensure_response( ( $route[1] )( $request ) ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				)
			);
		}
	}
}
