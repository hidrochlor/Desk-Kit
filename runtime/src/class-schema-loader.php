<?php
/**
 * Reads every JSON file in one folder of schema/.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Schema_Loader {

	private $dir;

	public function __construct( $dir ) {
		$this->dir = $dir;
	}

	/**
	 * @param string $folder Folder name inside schema/, e.g. "post-types".
	 * @return array[] One decoded array per valid JSON file.
	 */
	public function load( $folder ) {
		$items = array();
		$files = glob( $this->dir . $folder . '/*.json' );

		foreach ( $files ? $files : array() as $file ) {
			$data = json_decode( file_get_contents( $file ), true );

			if ( ! is_array( $data ) ) {
				error_log( 'Desk Runtime: invalid JSON in ' . $file );
				continue;
			}

			$items[] = $data;
		}

		return $items;
	}
}
