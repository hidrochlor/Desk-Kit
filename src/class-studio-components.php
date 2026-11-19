<?php
/**
 * Components: one name, three files.
 *
 *   parts/{name}.html                  markup (a block theme template part)
 *   styles/components/_{name}.scss     styles
 *   assets/js/components/{name}.js     script
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Components {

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

		$names = array_keys( $names );
		sort( $names );

		$list = array();

		foreach ( $names as $name ) {
			$files = array();

			foreach ( $this->paths( $name ) as $type => $rel ) {
				$files[ $type ] = is_file( WP_CONTENT_DIR . '/' . $rel ) ? $rel : null;
			}

			$list[] = array(
				'name'  => $name,
				'files' => $files,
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
				return new WP_Error( 'desk_studio_exists', 'A component with this name already exists.', array( 'status' => 409 ) );
			}
		}

		$starts = array(
			'html' => '<!-- wp:group {"tagName":"section","className":"' . $name . '"} -->' . "\n" .
				'<section class="wp-block-group ' . $name . '"></section>' . "\n" .
				'<!-- /wp:group -->' . "\n",
			'scss' => '.' . $name . " {\n}\n",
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
