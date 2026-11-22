<?php
/**
 * Parts: the sections of a page (hero, services, header, footer). One name, three files.
 *
 *   parts/{name}.html                  markup (a block theme template part)
 *
 * Not the reusable components of the Components panel: those are Desk_Studio_Library.
 *   styles/components/_{name}.scss     styles
 *   assets/js/components/{name}.js     script
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Parts {

	const THEME = 'themes/desk-theme';

	/**
	 * Relative paths (from wp-content) of the three files of a component.
	 */
	public function paths( $name ) {
		return array(
			'html' => self::THEME . '/parts/' . $name . '.html',
			'scss' => self::THEME . '/styles/components/_' . $name . '.scss',
			'js'   => self::THEME . '/assets/js/components/' . $name . '.js',
		);
	}

	public function is_valid_name( $name ) {
		return 1 === preg_match( '/^[a-z][a-z0-9-]{0,40}$/', (string) $name );
	}

	/**
	 * Every component found, with the files that exist (null when a file is missing).
	 */
	public function all() {
		$names = array();

		foreach ( $this->scan( 'parts/*.html', '' ) as $name ) {
			$names[ $name ] = true;
		}

		foreach ( $this->scan( 'styles/components/_*.scss', '_' ) as $name ) {
			$names[ $name ] = true;
		}

		foreach ( $this->scan( 'assets/js/components/*.js', '' ) as $name ) {
			$names[ $name ] = true;
		}

		// Components (components/x.json) share the styles and scripts folders: they are not parts.
		$names = array_filter(
			array_keys( $names ),
			fn( $name ) => ! is_file( WP_CONTENT_DIR . '/' . self::THEME . '/components/' . $name . '.json' )
		);
		sort( $names );

		$list = array();
		$used = $this->used();

		foreach ( $names as $name ) {
			$files = array();

			foreach ( $this->paths( $name ) as $type => $rel ) {
				$files[ $type ] = is_file( WP_CONTENT_DIR . '/' . $rel ) ? $rel : null;
			}

			$list[] = array(
				'name'  => $name,
				'files' => $files,
				'used'  => in_array( $name, $used, true ),
			);
		}

		return $list;
	}

	/**
	 * Creates the three files with a small starting point. Never overwrites.
	 *
	 * @return true|WP_Error
	 */
	public function create( $name ) {
		if ( ! $this->is_valid_name( $name ) ) {
			return new WP_Error( 'desk_studio_name', 'Use lowercase letters, numbers and dashes, starting with a letter.', array( 'status' => 400 ) );
		}

		$paths = $this->paths( $name );

		foreach ( $paths as $rel ) {
			if ( file_exists( WP_CONTENT_DIR . '/' . $rel ) ) {
				return new WP_Error( 'desk_studio_exists', 'A part with this name already exists.', array( 'status' => 409 ) );
			}
		}

		if ( file_exists( WP_CONTENT_DIR . '/' . self::THEME . '/components/' . $name . '.json' ) ) {
			return new WP_Error( 'desk_studio_exists', '"' . $name . '" is already a component.', array( 'status' => 409 ) );
		}

		// Empty: the template draws the section ({"slug":x,"tagName":"section"}), so WordPress adds
		// no extra <div>. Build what is inside, name the rows, then Auto-BEM adds the classes (the
		// block class on the template part, name__title... here) and their empty rules. Studio keeps
		// the Styles pane locked until the section has a class.
		$starts = array(
			'html' => '',
			'scss' => '',
			'js'   => '// ' . $name . "\n",
		);

		foreach ( $paths as $type => $rel ) {
			$abs = WP_CONTENT_DIR . '/' . $rel;
			wp_mkdir_p( dirname( $abs ) );

			if ( false === file_put_contents( $abs, $starts[ $type ], LOCK_EX ) ) {
				return new WP_Error( 'desk_studio_write', 'Could not create the files.', array( 'status' => 500 ) );
			}
		}

		return true;
	}

	/**
	 * Slugs of the parts that templates and parts use (in "slug":"x").
	 */
	public function used() {
		$used  = array();
		$files = array_merge(
			glob( WP_CONTENT_DIR . '/' . self::THEME . '/templates/*.html' ) ?: array(),
			glob( WP_CONTENT_DIR . '/' . self::THEME . '/parts/*.html' ) ?: array()
		);

		foreach ( $files as $file ) {
			if ( preg_match_all( '/"slug"\s*:\s*"([a-z0-9-]+)"/', (string) file_get_contents( $file ), $matches ) ) {
				$used = array_merge( $used, $matches[1] );
			}
		}

		return array_values( array_unique( $used ) );
	}

	/**
	 * Deletes a part's three files. Refused while a template or part still uses it, and for
	 * header and footer. Committed files can be brought back from Git.
	 *
	 * @return true|WP_Error
	 */
	public function delete( $name ) {
		if ( ! $this->is_valid_name( $name ) || in_array( $name, array( 'header', 'footer' ), true ) ) {
			return new WP_Error( 'desk_studio_name', 'That part cannot be deleted.', array( 'status' => 400 ) );
		}

		if ( in_array( $name, $this->used(), true ) ) {
			return new WP_Error( 'desk_studio_used', 'A page still uses "' . $name . '". Remove it there first.', array( 'status' => 409 ) );
		}

		foreach ( $this->paths( $name ) as $rel ) {
			$abs = WP_CONTENT_DIR . '/' . $rel;

			if ( is_file( $abs ) && ! unlink( $abs ) ) {
				return new WP_Error( 'desk_studio_delete', 'Could not delete ' . $rel . '.', array( 'status' => 500 ) );
			}
		}

		return true;
	}

	/**
	 * Renames a part: its three files, its BEM classes (from, from__x, from--y become to, to__x,
	 * to--y) in its HTML, SCSS and script, and its slug wherever a template or part uses it.
	 * Header and footer keep their names (the theme relies on them).
	 *
	 * @return true|WP_Error
	 */
	public function rename( $from, $to ) {
		if ( ! $this->is_valid_name( $from ) || ! $this->is_valid_name( $to ) ) {
			return new WP_Error( 'desk_studio_name', 'Use lowercase letters, numbers and dashes, starting with a letter.', array( 'status' => 400 ) );
		}

		if ( in_array( $from, array( 'header', 'footer' ), true ) ) {
			return new WP_Error( 'desk_studio_fixed', 'Header and footer keep their names.', array( 'status' => 400 ) );
		}

		$old = $this->paths( $from );
		$new = $this->paths( $to );

		if ( ! is_file( WP_CONTENT_DIR . '/' . $old['html'] ) ) {
			return new WP_Error( 'desk_studio_missing', 'That part does not exist.', array( 'status' => 404 ) );
		}

		foreach ( $new as $rel ) {
			if ( file_exists( WP_CONTENT_DIR . '/' . $rel ) ) {
				return new WP_Error( 'desk_studio_exists', 'A part called "' . $to . '" already exists.', array( 'status' => 409 ) );
			}
		}

		foreach ( $old as $type => $rel ) {
			$abs = WP_CONTENT_DIR . '/' . $rel;

			if ( ! is_file( $abs ) ) {
				continue;
			}

			$text = (string) file_get_contents( $abs );
			$text = 'html' === $type ? $this->rename_html_classes( $text, $from, $to ) : $this->rename_code_classes( $text, $from, $to );

			if ( false === file_put_contents( WP_CONTENT_DIR . '/' . $new[ $type ], $text, LOCK_EX ) ) {
				return new WP_Error( 'desk_studio_write', 'Could not write the renamed files.', array( 'status' => 500 ) );
			}

			unlink( $abs );
		}

		// Every template and part that uses the old slug.
		$users = array_merge(
			glob( WP_CONTENT_DIR . '/' . self::THEME . '/templates/*.html' ) ?: array(),
			glob( WP_CONTENT_DIR . '/' . self::THEME . '/parts/*.html' ) ?: array()
		);

		foreach ( $users as $file ) {
			$text    = (string) file_get_contents( $file );
			$updated = preg_replace( '/("slug"\s*:\s*")' . preg_quote( $from, '/' ) . '"/', '${1}' . $to . '"', $text );

			// The template draws the part's element: its className (on the same line) follows the name.
			$updated = preg_replace_callback(
				'/<!-- wp:template-part \{[^\n]*?"slug":"' . preg_quote( $to, '/' ) . '"[^\n]*?\/-->/',
				fn( $line ) => $this->rename_html_classes( $line[0], $from, $to ),
				$updated
			);

			if ( $updated !== $text ) {
				file_put_contents( $file, $updated, LOCK_EX );
			}
		}

		return true;
	}

	/** BEM class names inside class="..." attributes and "className" values. */
	private function rename_html_classes( $text, $from, $to ) {
		return preg_replace_callback(
			'/((?:\sclass=|"className":)")([^"]*)"/',
			function ( $match ) use ( $from, $to ) {
				return $match[1] . $this->rename_code_classes( $match[2], $from, $to, '' ) . '"';
			},
			$text
		);
	}

	/**
	 * "from__x" and "from--y" anywhere; ".from" in SCSS and scripts; in a class list (no dot)
	 * a bare "from" too.
	 */
	private function rename_code_classes( $text, $from, $to, $dot = '\.' ) {
		$name = preg_quote( $from, '/' );
		$text = preg_replace( '/(?<![\w-])' . $name . '(?=__|--)/', $to, $text );

		return preg_replace( '/(?<![\w-])(' . $dot . ')' . $name . '(?![\w-])/', '${1}' . $to, $text );
	}

	/**
	 * @param string $pattern Glob under the theme folder.
	 * @param string $prefix  Characters to strip from the start of the file name.
	 */
	private function scan( $pattern, $prefix ) {
		$files = glob( WP_CONTENT_DIR . '/' . self::THEME . '/' . $pattern );
		$names = array();

		foreach ( $files ? $files : array() as $file ) {
			$name = pathinfo( $file, PATHINFO_FILENAME );

			if ( '' !== $prefix && 0 === strpos( $name, $prefix ) ) {
				$name = substr( $name, strlen( $prefix ) );
			}

			if ( $this->is_valid_name( $name ) ) {
				$names[] = $name;
			}
		}

		return $names;
	}
}
