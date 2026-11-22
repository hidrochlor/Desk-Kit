<?php
/**
 * Safe SVG uploads, switched on in Studio > Settings > Site (settings.json "svgUploads").
 *
 * - Only administrators may upload SVG files.
 * - Every SVG is cleaned before WordPress saves it (Desk_Svg_Sanitizer). A file that cannot be
 *   cleaned is refused with a message.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Svg {

	private $sanitizer;

	public function __construct( Desk_Svg_Sanitizer $sanitizer ) {
		$this->sanitizer = $sanitizer;
	}

	public function register() {
		add_filter( 'upload_mimes', array( $this, 'allow' ) );
		add_filter( 'wp_check_filetype_and_ext', array( $this, 'check_type' ), 10, 4 );
		add_filter( 'wp_handle_upload_prefilter', array( $this, 'clean_upload' ) );
	}

	private function allowed_user() {
		return current_user_can( 'manage_options' ) && current_user_can( 'upload_files' );
	}

	public function allow( $mimes ) {
		if ( $this->allowed_user() ) {
			$mimes['svg'] = 'image/svg+xml';
		}

		return $mimes;
	}

	/**
	 * WordPress checks a file's real type. Some servers report SVG as text; accept it as SVG
	 * when the name ends in .svg and the user may upload SVG (the file is cleaned anyway).
	 */
	public function check_type( $data, $file, $filename, $mimes ) {
		if ( $this->allowed_user() && 'svg' === strtolower( pathinfo( (string) $filename, PATHINFO_EXTENSION ) ) ) {
			$data['ext']             = 'svg';
			$data['type']            = 'image/svg+xml';
			$data['proper_filename'] = $data['proper_filename'] ?? false;
		}

		return $data;
	}

	/** Cleans the uploaded file in place before WordPress moves it into uploads/. */
	public function clean_upload( $file ) {
		if ( 'svg' !== strtolower( pathinfo( (string) ( $file['name'] ?? '' ), PATHINFO_EXTENSION ) ) ) {
			return $file;
		}

		if ( ! $this->allowed_user() ) {
			$file['error'] = 'Only administrators can upload SVG files.';
			return $file;
		}

		$clean = $this->sanitizer->clean( file_get_contents( $file['tmp_name'] ) );

		if ( is_wp_error( $clean ) ) {
			$file['error'] = $clean->get_error_message();
			return $file;
		}

		file_put_contents( $file['tmp_name'], $clean );
		$file['size'] = strlen( $clean );

		return $file;
	}
}
