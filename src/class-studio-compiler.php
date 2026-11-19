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
	 * @return true|WP_Error
	 */
	public function compile() {
		require_once DESK_STUDIO_DIR . 'vendor/scssphp/scss.inc.php';

		$compiler = new \ScssPhp\ScssPhp\Compiler();
		$compiler->setImportPaths( $this->styles_dir() );
		$compiler->setOutputStyle( \ScssPhp\ScssPhp\OutputStyle::EXPANDED );
		$compiler->setLogger( new \ScssPhp\ScssPhp\Logger\QuietLogger() );

		try {
			$css = $compiler->compileString( $this->build_source() )->getCss();
		} catch ( \Exception $error ) {
			return new WP_Error( 'desk_studio_scss', $error->getMessage(), array( 'status' => 400 ) );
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
	 * The master sheet: tokens first, then every component partial.
	 */
	private function build_source() {
		$lines = array();

		if ( is_file( $this->styles_dir() . '/_tokens.scss' ) ) {
			$lines[] = "@import 'tokens';";
		}

		foreach ( $this->component_files() as $file ) {
			$name    = substr( basename( $file ), 1, -5 );
			$lines[] = "@import 'components/{$name}';";
		}

		return implode( "\n", $lines ) . "\n";
	}

	private function component_files() {
		$files = glob( $this->styles_dir() . '/components/_*.scss' );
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
