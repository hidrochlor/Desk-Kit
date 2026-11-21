<?php
/**
 * REST API for the file tree and for reading and saving files.
 * Only listed folders and file types are reachable. Paths are relative to wp-content.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Files {

	const REST_NAMESPACE = 'desk-studio/v1';
	const ROOTS          = array( 'themes/desk-theme', 'plugins/desk-runtime/schema' );
	const EXTENSIONS     = array( 'html', 'css', 'scss', 'js', 'json' );
	const MAX_BYTES      = 1048576;

	/** Files that are not worth showing: generated, or never edited by hand. */
	const HIDDEN = array(
		'themes/desk-theme/assets/css/main.css',
		'themes/desk-theme/style.css',
	);

	/** Names shown for the two top folders. */
	const ROOT_LABELS = array(
		'themes/desk-theme'           => 'Theme',
		'plugins/desk-runtime/schema' => 'Post types and fields',
	);

	private $compiler;
	private $drafts;

	public function __construct( Desk_Studio_Compiler $compiler, Desk_Studio_Drafts $drafts ) {
		$this->compiler = $compiler;
		$this->drafts   = $drafts;
	}

	public function register() {
		add_action( 'rest_api_init', array( $this, 'routes' ) );
	}

	public function routes() {
		register_rest_route(
			self::REST_NAMESPACE,
			'/tree',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'get_tree' ),
				'permission_callback' => array( $this, 'can_use' ),
			)
		);

		register_rest_route(
			self::REST_NAMESPACE,
			'/file',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this, 'read_file' ),
					'permission_callback' => array( $this, 'can_use' ),
					'args'                => array(
						'path' => array(
							'required' => true,
							'type'     => 'string',
						),
					),
				),
				array(
					'methods'             => 'PUT',
					'callback'            => array( $this, 'write_file' ),
					'permission_callback' => array( $this, 'can_use' ),
					'args'                => array(
						'path'    => array(
							'required' => true,
							'type'     => 'string',
						),
						'content' => array(
							'required' => true,
							'type'     => 'string',
						),
						'mtime'   => array(
							'required' => true,
							'type'     => 'integer',
						),
					),
				),
			)
		);

		register_rest_route(
			self::REST_NAMESPACE,
			'/mtimes',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'mtimes' ),
				'permission_callback' => array( $this, 'can_use' ),
				'args'                => array(
					'paths' => array(
						'required' => true,
						'type'     => 'array',
					),
				),
			)
		);
	}

	/**
	 * Modified times of many files in one request (0 = missing), so Studio can see which open
	 * files changed on disk without reading each one.
	 */
	public function mtimes( WP_REST_Request $request ) {
		$times = array();

		foreach ( array_slice( (array) $request['paths'], 0, 200 ) as $rel ) {
			$real                   = $this->resolve( $rel );
			$times[ (string) $rel ] = $real ? filemtime( $real ) : 0;
		}

		return $times;
	}

	public function can_use() {
		return Desk_Studio_Guard::can_use();
	}

	public function get_tree() {
		$tree = array();

		foreach ( self::ROOTS as $root ) {
			$abs = WP_CONTENT_DIR . '/' . $root;

			if ( is_dir( $abs ) ) {
				$tree[] = $this->scan( $abs, $root, self::ROOT_LABELS[ $root ] );
			}
		}

		return $tree;
	}

	public function read_file( WP_REST_Request $request ) {
		$real = $this->resolve( $request['path'] );

		if ( null === $real ) {
			return new WP_Error( 'desk_studio_path', 'File not available.', array( 'status' => 404 ) );
		}

		clearstatcache( true, $real );

		if ( filesize( $real ) > self::MAX_BYTES ) {
			return new WP_Error( 'desk_studio_size', 'File too large.', array( 'status' => 413 ) );
		}

		return array(
			'path'    => $request['path'],
			'content' => file_get_contents( $real ),
			'mtime'   => filemtime( $real ),
		);
	}

	public function write_file( WP_REST_Request $request ) {
		$real = $this->resolve( $request['path'] );

		if ( null === $real ) {
			return new WP_Error( 'desk_studio_path', 'File not available.', array( 'status' => 404 ) );
		}

		clearstatcache( true, $real );

		// Claude may edit files on disk too. Refuse to overwrite a newer version.
		if ( filemtime( $real ) !== (int) $request['mtime'] ) {
			return new WP_Error( 'desk_studio_conflict', 'The file changed on disk since you opened it. Reload it first.', array( 'status' => 409 ) );
		}

		$content = (string) $request['content'];

		if ( strlen( $content ) > self::MAX_BYTES ) {
			return new WP_Error( 'desk_studio_size', 'File too large.', array( 'status' => 413 ) );
		}

		// A broken JSON file can break the whole site, so refuse it.
		if ( 'json' === $this->extension( $real ) && null === json_decode( $content ) ) {
			return new WP_Error( 'desk_studio_json', 'Not saved: this is not valid JSON.', array( 'status' => 400 ) );
		}

		if ( false === file_put_contents( $real, $content, LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_write', 'Could not write the file.', array( 'status' => 500 ) );
		}

		clearstatcache( true, $real );

		$response = array( 'mtime' => filemtime( $real ) );

		// The canvas showed this file's unsaved text until now. The saved file takes over.
		$this->drafts->forget( (string) $request['path'] );

		// Saving SCSS rebuilds the site stylesheet. A SCSS mistake is reported, not hidden.
		if ( 'scss' === $this->extension( $real ) ) {
			$compiled            = $this->compiler->compile();
			$response['compile'] = array(
				'error' => is_wp_error( $compiled ) ? $compiled->get_error_message() : null,
			);
		}

		return $response;
	}

	private function scan( $abs, $rel, $label ) {
		$node = array(
			'name'     => $label,
			'path'     => $rel,
			'type'     => 'dir',
			'children' => array(),
		);

		$entries = scandir( $abs );

		// Folders first, then files, each in name order.
		usort(
			$entries,
			function ( $a, $b ) use ( $abs ) {
				$a_dir = is_dir( $abs . '/' . $a );
				$b_dir = is_dir( $abs . '/' . $b );

				return $a_dir === $b_dir ? strcasecmp( $a, $b ) : ( $a_dir ? -1 : 1 );
			}
		);

		foreach ( $entries as $entry ) {
			if ( '.' === $entry[0] || in_array( $rel . '/' . $entry, self::HIDDEN, true ) ) {
				continue;
			}

			$child_abs = $abs . '/' . $entry;
			$child_rel = $rel . '/' . $entry;

			if ( is_link( $child_abs ) ) {
				continue;
			}

			if ( is_dir( $child_abs ) ) {
				$dir = $this->scan( $child_abs, $child_rel, $entry );

				// A folder that only holds one folder is shown as one line: assets / js / components.
				while ( 1 === count( $dir['children'] ) && 'dir' === $dir['children'][0]['type'] ) {
					$inner = $dir['children'][0];
					$dir   = array(
						'name'     => $dir['name'] . ' / ' . $inner['name'],
						'path'     => $inner['path'],
						'type'     => 'dir',
						'children' => $inner['children'],
					);
				}

				if ( $dir['children'] ) {
					$node['children'][] = $dir;
				}
			} elseif ( in_array( $this->extension( $entry ), self::EXTENSIONS, true ) ) {
				$node['children'][] = array(
					'name' => $entry,
					'path' => $child_rel,
					'type' => 'file',
				);
			}
		}

		return $node;
	}

	/**
	 * Turns a relative path into a real file path, or null if it is not allowed.
	 */
	private function resolve( $rel ) {
		$rel = ltrim( str_replace( '\\', '/', (string) $rel ), '/' );

		if ( false !== strpos( $rel, '..' ) ) {
			return null;
		}

		$real = realpath( WP_CONTENT_DIR . '/' . $rel );

		if ( false === $real || ! is_file( $real ) ) {
			return null;
		}

		if ( ! in_array( $this->extension( $real ), self::EXTENSIONS, true ) ) {
			return null;
		}

		foreach ( self::ROOTS as $root ) {
			$root_real = realpath( WP_CONTENT_DIR . '/' . $root );

			if ( $root_real && 0 === strpos( $real, $root_real . DIRECTORY_SEPARATOR ) ) {
				return $real;
			}
		}

		return null;
	}

	private function extension( $name ) {
		return strtolower( pathinfo( $name, PATHINFO_EXTENSION ) );
	}
}
