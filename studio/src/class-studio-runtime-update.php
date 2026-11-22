<?php
/**
 * Settings > Site > Runtime plugin: the site's copy of desk-runtime against the kit's master
 * (plan: docs/desk-kit.md). The runtime is edited only in the kit; a site takes a new version when
 * the user presses Update, so one change cannot break every site at once.
 *
 * Update = the kit's files replace the site's copy, files the kit no longer has are removed, the
 * site's own files stay (schema/ = its content types, settings.json = its switches, deploy.json),
 * then one commit of plugins/desk-runtime. The next deploy sends it.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Runtime_Update {

	/** Belong to the site, never copied over or removed. */
	const SITE_OWNED = array( 'schema', 'settings.json', 'deploy.json' );

	private $git;

	public function __construct( Desk_Studio_Git $git ) {
		$this->git = $git;
	}

	/** The kit's runtime: Studio is the kit's studio/ folder (DESK_STUDIO_DIR is its real path). */
	private function kit_dir() {
		$dir = dirname( rtrim( DESK_STUDIO_DIR, '/\\' ) ) . '/runtime';

		return is_file( $dir . '/desk-runtime.php' ) ? $dir : null;
	}

	private function site_dir() {
		return WP_CONTENT_DIR . '/plugins/desk-runtime';
	}

	private function version( $dir ) {
		$file = $dir . '/desk-runtime.php';

		if ( ! is_file( $file ) ) {
			return null;
		}

		return preg_match( "/DESK_RUNTIME_VERSION',\\s*'([^']+)'/", (string) file_get_contents( $file ), $match ) ? $match[1] : null;
	}

	/** Relative path => md5 of every runtime file, without the site's own ones. */
	private function files( $dir ) {
		$out = array();

		if ( ! is_dir( $dir ) ) {
			return $out;
		}

		$items = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $dir, FilesystemIterator::SKIP_DOTS ) );

		foreach ( $items as $item ) {
			if ( ! $item->isFile() ) {
				continue;
			}

			$rel = str_replace( '\\', '/', substr( $item->getPathname(), strlen( $dir ) + 1 ) );

			if ( ! in_array( strtok( $rel, '/' ), self::SITE_OWNED, true ) ) {
				$out[ $rel ] = md5_file( $item->getPathname() );
			}
		}

		ksort( $out );
		return $out;
	}

	/**
	 * @return array { site, kit, state, changed: [paths], message }
	 *   state: no-kit | missing | same | update | edited | newer
	 */
	public function status() {
		$kit  = $this->kit_dir();
		$site = $this->version( $this->site_dir() );

		if ( ! $kit ) {
			return array( 'site' => $site, 'kit' => null, 'state' => 'no-kit', 'changed' => array(), 'message' => 'Studio is not running from desk-kit, so there is nothing to compare with.' );
		}

		$kit_version = $this->version( $kit );
		$kit_files   = $this->files( $kit );
		$site_files  = $this->files( $this->site_dir() );
		$changed     = array_keys( array_merge( array_diff_assoc( $kit_files, $site_files ), array_diff_key( $site_files, $kit_files ) ) );
		sort( $changed );

		if ( null === $site ) {
			$state = 'missing';
		} elseif ( ! $changed ) {
			$state = 'same';
		} elseif ( version_compare( $kit_version, $site, '>' ) ) {
			$state = 'update';
		} elseif ( version_compare( $kit_version, $site, '<' ) ) {
			$state = 'newer';
		} else {
			$state = 'edited';
		}

		$messages = array(
			'missing' => 'This site has no desk-runtime. Run desk new in its site shell.',
			'same'    => 'Up to date with the kit.',
			'update'  => 'Version ' . $kit_version . ' is in the kit.',
			'newer'   => 'This site has a NEWER runtime than the kit (' . $site . '). Edits belong in the kit: copy them there first.',
			'edited'  => 'This site\'s runtime was edited (same version, other files). Edits belong in the kit: copy them there first.',
		);

		return array(
			'site'    => $site,
			'kit'     => $kit_version,
			'state'   => $state,
			'changed' => $changed,
			'message' => $messages[ $state ],
		);
	}

	/** Takes the kit's version. Only when the kit's is newer (state "update"). */
	public function update() {
		$status = $this->status();

		if ( 'update' !== $status['state'] ) {
			return new WP_Error( 'desk_runtime', $status['message'], array( 'status' => 409 ) );
		}

		$kit  = $this->kit_dir();
		$site = $this->site_dir();

		foreach ( array_keys( $this->files( $site ) ) as $rel ) {
			if ( ! is_file( $kit . '/' . $rel ) ) {
				unlink( $site . '/' . $rel );
			}
		}

		foreach ( array_keys( $this->files( $kit ) ) as $rel ) {
			wp_mkdir_p( dirname( $site . '/' . $rel ) );

			if ( ! copy( $kit . '/' . $rel, $site . '/' . $rel ) ) {
				return new WP_Error( 'desk_runtime', 'Could not copy ' . $rel . '. The runtime may be half updated: press Update again.', array( 'status' => 500 ) );
			}
		}

		// Folders the kit no longer has, left empty.
		$dirs = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $site, FilesystemIterator::SKIP_DOTS ), RecursiveIteratorIterator::CHILD_FIRST );

		foreach ( $dirs as $dir ) {
			if ( $dir->isDir() && ! ( new FilesystemIterator( $dir->getPathname() ) )->valid() ) {
				rmdir( $dir->getPathname() );
			}
		}

		$result           = $this->status();
		$result['commit'] = $this->commit( $status['site'], $status['kit'] );

		return $result;
	}

	/** One commit holding only the runtime. No Git here (a site not set up yet): nothing to do. */
	private function commit( $from, $to ) {
		if ( ! is_dir( $this->git->dir() . '/.git' ) ) {
			return null;
		}

		$path = 'plugins/desk-runtime';
		$this->git->run( array( 'add', '-A', '--', $path ) );
		$done = $this->git->run( array( 'commit', '-q', '-m', 'Runtime ' . $from . ' -> ' . $to . ' (from desk-kit)', '--', $path ) );

		return 0 === $done['code'] ? 'Runtime ' . $from . ' -> ' . $to : null;
	}

	public function routes() {
		$routes = array(
			'/runtime'        => array( 'GET', fn() => $this->status() ),
			'/runtime/update' => array( 'POST', fn() => $this->update() ),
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
