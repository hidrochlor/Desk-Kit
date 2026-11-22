<?php
/**
 * Compiles the theme's SCSS into one stylesheet.
 *
 * Source:  themes/desk-theme/styles/_tokens.scss and styles/components/_*.scss
 * Output:  themes/desk-theme/assets/css/main.css (committed, because the live server cannot compile SCSS)
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}


class Desk_Studio_Compiler {

	const STYLES_DIR = 'themes/desk-theme/styles';
	const OUTPUT     = 'themes/desk-theme/assets/css/main.css';

	public function styles_dir() {
		return WP_CONTENT_DIR . '/' . self::STYLES_DIR;
	}

	public function output_file() {
		return WP_CONTENT_DIR . '/' . self::OUTPUT;
	}

	/**
	 * True when any SCSS file is newer than the compiled stylesheet.
	 */
	public function is_stale() {
		$output = $this->output_file();

		if ( ! is_file( $output ) ) {
			return true;
		}

		clearstatcache();
		$built = filemtime( $output );

		foreach ( $this->source_files() as $file ) {
			if ( filemtime( $file ) > $built ) {
				return true;
			}
		}

		return false;
	}

	/**
	 * Builds main.css from the files on disk.
	 *
	 * @return true|WP_Error
	 */
	public function compile() {
		$css = $this->build_css( $this->styles_dir() );

		if ( is_wp_error( $css ) ) {
			return $css;
		}

		$output = $this->output_file();
		wp_mkdir_p( dirname( $output ) );

		$result = "/* Compiled by Desk Studio. Edit the SCSS, not this file. */\n" . $css;

		// Same output as before: leave the file alone, so nothing downstream sees a change.
		if ( is_readable( $output ) && file_get_contents( $output ) === $result ) {
			return true;
		}

		if ( false === file_put_contents( $output, $result, LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_write', 'Could not write the compiled stylesheet.', array( 'status' => 500 ) );
		}

		return true;
	}

	/**
	 * Live preview: the CSS the site would get if the unsaved SCSS were saved. Writes nothing in
	 * the theme. The styles folder is copied to a temporary folder, the unsaved files are written
	 * over their copies, and that copy is compiled (so error line numbers match the real files).
	 *
	 * @param array $drafts { 'themes/desk-theme/styles/components/_x.scss' => text }
	 * @return string|WP_Error
	 */
	public function preview( array $drafts ) {
		$temp = trailingslashit( get_temp_dir() ) . 'desk-studio-preview-' . wp_generate_password( 8, false );

		if ( ! wp_mkdir_p( $temp . '/components' ) ) {
			return new WP_Error( 'desk_studio_temp', 'Could not make a temporary folder.', array( 'status' => 500 ) );
		}

		$token = $this->styles_dir() . '/_tokens.scss';

		if ( is_file( $token ) ) {
			copy( $token, $temp . '/_tokens.scss' );
		}

		foreach ( $this->component_files() as $file ) {
			copy( $file, $temp . '/components/' . basename( $file ) );
		}

		foreach ( $drafts as $path => $text ) {
			$name = $this->draft_name( $path );

			if ( null !== $name ) {
				file_put_contents( $temp . '/' . $name, (string) $text );
			}
		}

		$css = $this->build_css( $temp );

		foreach ( array_merge( glob( $temp . '/components/*' ) ?: array(), glob( $temp . '/*.scss' ) ?: array() ) as $file ) {
			unlink( $file );
		}

		rmdir( $temp . '/components' );
		rmdir( $temp );

		if ( is_wp_error( $css ) ) {
			// Name the real file in the message, not the temporary copy.
			return new WP_Error( $css->get_error_code(), str_replace( wp_normalize_path( $temp ), self::STYLES_DIR, wp_normalize_path( $css->get_error_message() ) ), array( 'status' => 400 ) );
		}

		return $css;
	}

	/**
	 * 'themes/desk-theme/styles/components/_x.scss' -> 'components/_x.scss'; '_tokens.scss' stays.
	 * Anything else (another folder, not SCSS) -> null.
	 */
	private function draft_name( $path ) {
		$path = (string) $path;

		if ( self::STYLES_DIR . '/_tokens.scss' === $path ) {
			return '_tokens.scss';
		}

		if ( preg_match( '#^' . preg_quote( self::STYLES_DIR, '#' ) . '/components/(_[a-z0-9-]+\.scss)$#', $path, $match ) ) {
			return 'components/' . $match[1];
		}

		return null;
	}

	/**
	 * Compiles the tokens and every component partial found in $dir.
	 *
	 * @return string|WP_Error
	 */
	private function build_css( $dir ) {
		require_once DESK_STUDIO_DIR . 'vendor/scssphp/scss.inc.php';

		$compiler = new \ScssPhp\ScssPhp\Compiler();
		$compiler->setImportPaths( $dir );
		$compiler->setOutputStyle( \ScssPhp\ScssPhp\OutputStyle::EXPANDED );
		$compiler->setLogger( new \ScssPhp\ScssPhp\Logger\QuietLogger() );

		try {
			return $compiler->compileString( $this->build_source( $dir ) )->getCss();
		} catch ( \Exception $error ) {
			return new WP_Error( 'desk_studio_scss', $error->getMessage(), array( 'status' => 400 ) );
		}
	}

	/**
	 * The master sheet: tokens first, then every component partial.
	 */
	private function build_source( $dir ) {
		$lines = array();

		if ( is_file( $dir . '/_tokens.scss' ) ) {
			$lines[] = "@import 'tokens';";
		}

		foreach ( $this->component_files( $dir ) as $file ) {
			$name    = substr( basename( $file ), 1, -5 );
			$lines[] = "@import 'components/{$name}';";
		}

		return implode( "\n", $lines ) . "\n";
	}

	private function component_files( $dir = null ) {
		$files = glob( ( $dir ? $dir : $this->styles_dir() ) . '/components/_*.scss' );
		$files = $files ? $files : array();
		sort( $files );

		return $files;
	}

	private function source_files() {
		$files = $this->component_files();
		$token = $this->styles_dir() . '/_tokens.scss';

		if ( is_file( $token ) ) {
			$files[] = $token;
		}

		return $files;
	}
}
