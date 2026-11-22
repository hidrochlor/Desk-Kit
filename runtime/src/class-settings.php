<?php
/**
 * Site switches, stored in settings.json next to this plugin so they deploy with it.
 * Studio > Settings > Site writes the file.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Settings {

	const DEFAULTS = array(
		'svgUploads'   => false,
		'imageQuality' => 82, // WebP quality, 40-100 (Studio > Content hub > Media)
	);

	private $values;

	public function __construct( $file ) {
		$data         = is_file( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : null;
		$this->values = array_merge( self::DEFAULTS, is_array( $data ) ? array_intersect_key( $data, self::DEFAULTS ) : array() );
	}

	public function on( $key ) {
		return ! empty( $this->values[ $key ] );
	}

	public function value( $key ) {
		return $this->values[ $key ] ?? null;
	}
}
