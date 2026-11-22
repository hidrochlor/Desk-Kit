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

		// Artefacts search: the lines of the tree's files that hold the text.
		register_rest_route(
			self::REST_NAMESPACE,
			'/files/search',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'search' ),
				'permission_callback' => array( $this, 'can_use' ),
				'args'                => array(
					'q' => array(
						'required' => true,
						'type'     => 'string',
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

	const SEARCH_PER_FILE = 20;
	const SEARCH_TOTAL    = 300;

	/**
	 * Every line holding the text (ignoring case) in the files the tree shows (files on disk:
	 * unsaved changes are not seen). { files: [ {path, count, hits: [{line, text, at, len}]} ], more }.
	 * at/len = the match inside text. A file lists at most 20 lines (count has them all); the
	 * whole search stops at 300.
	 * A class (`hero__title`, `.hero__title`) also finds `&__title` in SCSS files that style `.hero`.
	 * HTML lines that only hold hidden block markers are skipped (the editor hides them).
	 */
	public function search( WP_REST_Request $request ) {
		$query = trim( (string) $request['q'] );
		$out   = array();
		$total = 0;
		$more  = false;

		if ( strlen( $query ) < 2 ) {
			return array(
				'files' => $out,
				'more'  => $more,
			);
		}

		// ".hero__title" means the class: find it without the dot (HTML has no dot).
		$needle = preg_match( '/^\.-?[A-Za-z_][\w-]*$/', $query ) ? substr( $query, 1 ) : $query;
		$bem    = preg_match( '/^(-?[A-Za-z_][\w-]*?)((?:__|--)[\w-]+)$/', $needle, $m ) ? $m : null;

		foreach ( $this->tree_files( $this->get_tree() ) as $rel ) {
			$real = $this->resolve( $rel );

			if ( ! $real || filesize( $real ) > self::MAX_BYTES ) {
				continue;
			}

			$text   = (string) file_get_contents( $real );
			$ext    = $this->extension( $rel );
			$nested = null;

			if ( $bem && 'scss' === $ext && preg_match( '/\.' . preg_quote( $bem[1], '/' ) . '(?![\w-])/i', $text ) ) {
				$nested = '/&' . preg_quote( $bem[2], '/' ) . '(?![\w-])/i';
			}

			$hits  = array();
			$count = 0;

			foreach ( preg_split( '/\r\n|\n/', $text ) as $i => $line ) {
				$found = self::find( $line, $needle, $nested );

				if ( ! $found || ( 'html' === $ext && self::hidden_line( $line ) ) ) {
					continue;
				}

				++$count;

				if ( count( $hits ) < self::SEARCH_PER_FILE && $total < self::SEARCH_TOTAL ) {
					$hits[] = array_merge( array( 'line' => $i + 1 ), self::snippet( $line, $found[0], $found[1] ) );
					++$total;
				}
			}

			if ( $count ) {
				$out[] = array(
					'path'  => $rel,
					'count' => $count,
					'hits'  => $hits,
				);
			}

			if ( $total >= self::SEARCH_TOTAL ) {
				$more = true;
				break;
			}
		}

		return array(
			'files' => $out,
			'more'  => $more,
		);
	}

	// [at, length] of the match in the line (characters), or null.
	private static function find( $line, $needle, $nested ) {
		$at = stripos( $line, $needle );

		if ( false !== $at ) {
			return array( mb_strlen( substr( $line, 0, $at ) ), mb_strlen( $needle ) );
		}

		if ( $nested && preg_match( $nested, $line, $m, PREG_OFFSET_CAPTURE ) ) {
			return array( mb_strlen( substr( $line, 0, $m[0][1] ) ), mb_strlen( $m[0][0] ) );
		}

		return null;
	}

	// A line with nothing but opening/closing block markers: the editor hides it. A self-closing
	// block (`<!-- wp:post-title {...} /-->`) shows as a label, so it counts.
	private static function hidden_line( $line ) {
		if ( false !== strpos( $line, '/-->' ) ) {
			return false;
		}

		return false !== strpos( $line, '<!--' ) && '' === trim( preg_replace( '/<!--\s+\/?wp:.*?-->/', '', $line ) );
	}

	private function tree_files( $nodes ) {
		$out = array();

		foreach ( $nodes as $node ) {
			if ( 'file' === $node['type'] ) {
				$out[] = $node['path'];
			} else {
				$out = array_merge( $out, $this->tree_files( $node['children'] ) );
			}
		}

		return $out;
	}

	// {text, at, len}: the line without its indent; a long one is cut around the match.
	private static function snippet( $line, $at, $len ) {
		$lead = mb_strlen( $line ) - mb_strlen( ltrim( $line ) );
		$line = ltrim( $line );
		$at  -= $lead;

		if ( mb_strlen( $line ) > 100 ) {
			$from = max( 0, $at - 30 );
			$cut  = ( $from > 0 ? '…' : '' ) . mb_substr( $line, $from, 100 ) . ( $from + 100 < mb_strlen( $line ) ? '…' : '' );
			$at   = $at - $from + ( $from > 0 ? 1 : 0 );
			$line = $cut;
		}

		return array(
			'text' => $line,
			'at'   => $at,
			'len'  => $len,
		);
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
