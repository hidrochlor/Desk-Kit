<?php
/**
 * Loads a Studio class from its file the first time it is used.
 * Desk_Studio_Build_Api lives in src/class-studio-build-api.php.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Loader {

	const PREFIX = 'Desk_Studio_';

	public static function register() {
		spl_autoload_register( array( __CLASS__, 'load' ) );
	}

	public static function load( $class ) {
		if ( 0 !== strpos( $class, self::PREFIX ) ) {
			return;
		}

		$name = strtolower( str_replace( '_', '-', substr( $class, strlen( self::PREFIX ) ) ) );
		$file = DESK_STUDIO_DIR . 'src/class-studio-' . $name . '.php';

		if ( is_file( $file ) ) {
			require_once $file;
		}
	}
}
