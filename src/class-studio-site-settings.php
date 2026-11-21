<?php
/**
 * Settings > Site: switches the Runtime plugin reads from plugins/desk-runtime/settings.json.
 * A file, not the database, so the switches deploy with the site.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Site_Settings {

	const FILE = 'plugins/desk-runtime/settings.json';

	/** Known switches and their defaults. Anything else is ignored. */
	const DEFAULTS = array(
		'svgUploads'   => false,
		'imageQuality' => 82,
	);

	private function path() {
		return WP_CONTENT_DIR . '/' . self::FILE;
	}

	public function read() {
		$data = is_file( $this->path() ) ? json_decode( (string) file_get_contents( $this->path() ), true ) : null;

		return array_merge( self::DEFAULTS, is_array( $data ) ? array_intersect_key( $data, self::DEFAULTS ) : array() );
	}

	/**
	 * @return array|WP_Error The saved settings.
	 */
	public function save( $input ) {
		$values = $this->read();

		foreach ( self::DEFAULTS as $key => $default ) {
			if ( is_array( $input ) && array_key_exists( $key, $input ) ) {
				// Switches are true/false; numbers (image quality) stay numbers, 40-100.
				$values[ $key ] = is_int( $default ) ? max( 40, min( 100, (int) $input[ $key ] ) ) : (bool) $input[ $key ];
			}
		}

		$json = wp_json_encode( $values, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) . "\n";

		if ( false === file_put_contents( $this->path(), $json, LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_settings', 'Could not write ' . self::FILE . '.', array( 'status' => 500 ) );
		}

		return $values;
	}
}
