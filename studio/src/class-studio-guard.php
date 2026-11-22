<?php
/**
 * Decides whether Studio may run.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Guard {

	/**
	 * True only when the site address is local (.local, .test, .localhost or localhost).
	 */
	public static function is_local() {
		$host = (string) wp_parse_url( home_url(), PHP_URL_HOST );

		return 1 === preg_match( '/(^localhost$|\.(local|test|localhost)$)/i', $host );
	}

	/**
	 * Who may use the Studio API.
	 */
	public static function can_use() {
		return current_user_can( 'manage_options' );
	}
}
