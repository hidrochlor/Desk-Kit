<?php
/**
 * Font files for the Design view, hosted with the theme (no request to Google from the site).
 *
 * The catalogue and the files come from Fontsource (api.fontsource.org, files on jsDelivr), which
 * serves the open-source Google Fonts. Studio asks it only while you design, on this laptop.
 * Files land in themes/desk-theme/assets/fonts/{id}/{id}-{weight}-{style}.woff2 (latin letters),
 * so they deploy with the theme; theme.json's fontFace entries make WordPress print @font-face.
 *
 * The assets/fonts folder is Studio's: on every Design save, files no font uses are deleted.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Fonts {

	const DIR       = 'themes/desk-theme/assets/fonts';
	const API       = 'https://api.fontsource.org/v1/fonts';
	const SUBSET    = 'latin';
	const CACHE     = 'desk_studio_font_catalogue';
	const ID        = '/^[a-z0-9][a-z0-9-]{0,60}$/';
	const FILE      = '#^assets/fonts/([a-z0-9][a-z0-9-]{0,60})/\1-([1-9]00)-(normal|italic)\.woff2$#';
	const USERAGENT = 'Desk-Studio-local';

	private function dir() {
		return WP_CONTENT_DIR . '/' . self::DIR;
	}

	/** 'assets/fonts/inter/inter-400-normal.woff2' (relative to the theme) for a face. */
	public static function file_of( $id, $weight, $style ) {
		return 'assets/fonts/' . $id . '/' . $id . '-' . $weight . '-' . $style . '.woff2';
	}

	/** null, or [id, weight, style] when the path is one of Studio's font files. */
	public static function parse( $file ) {
		return is_string( $file ) && preg_match( self::FILE, $file, $m ) ? array( $m[1], $m[2], $m[3] ) : null;
	}

	public static function size( $file ) {
		$path = WP_CONTENT_DIR . '/themes/desk-theme/' . $file;
		return is_file( $path ) ? (int) filesize( $path ) : 0;
	}

	/**
	 * Every family with latin letters, small enough to send to the browser once:
	 * [ [id, family, category, weights[], hasItalic], ... ]. Cached for a week.
	 */
	public function catalogue() {
		$cached = get_transient( self::CACHE );

		if ( is_array( $cached ) && $cached ) {
			return $cached;
		}

		$data = $this->get_json( self::API );

		if ( is_wp_error( $data ) ) {
			return $data;
		}

		$out = array();

		foreach ( $data as $font ) {
			if ( ! isset( $font['id'], $font['family'], $font['weights'] ) || ! in_array( self::SUBSET, (array) ( $font['subsets'] ?? array() ), true ) ) {
				continue;
			}

			$out[] = array(
				(string) $font['id'],
				(string) $font['family'],
				(string) ( $font['category'] ?? '' ),
				array_values( array_map( 'intval', (array) $font['weights'] ) ),
				in_array( 'italic', (array) ( $font['styles'] ?? array() ), true ),
			);
		}

		usort( $out, fn( $a, $b ) => strcasecmp( $a[1], $b[1] ) );
		set_transient( self::CACHE, $out, WEEK_IN_SECONDS );

		return $out;
	}

	/**
	 * Downloads one weight/style of a family into the theme (once; an existing file is kept).
	 *
	 * @return array|WP_Error {file, size}
	 */
	public function fetch( $id, $weight, $style ) {
		$id     = (string) $id;
		$weight = (string) $weight;
		$style  = (string) $style;

		if ( ! preg_match( self::ID, $id ) || ! preg_match( '/^[1-9]00$/', $weight ) || ! in_array( $style, array( 'normal', 'italic' ), true ) ) {
			return new WP_Error( 'desk_studio_font', 'Unknown font or weight.', array( 'status' => 400 ) );
		}

		$file = self::file_of( $id, $weight, $style );
		$path = WP_CONTENT_DIR . '/themes/desk-theme/' . $file;

		if ( is_file( $path ) && filesize( $path ) > 0 ) {
			return array(
				'file' => $file,
				'size' => (int) filesize( $path ),
			);
		}

		$font = $this->get_json( self::API . '/' . $id );

		if ( is_wp_error( $font ) ) {
			return $font;
		}

		$url = $font['variants'][ $weight ][ $style ][ self::SUBSET ]['url']['woff2'] ?? '';

		if ( ! is_string( $url ) || ! preg_match( '#^https://cdn\.jsdelivr\.net/fontsource/fonts/[^"\s]+\.woff2$#', $url ) ) {
			return new WP_Error( 'desk_studio_font', $font['family'] . ' has no ' . $weight . ( 'italic' === $style ? ' italic' : '' ) . ' with latin letters.', array( 'status' => 404 ) );
		}

		$response = wp_remote_get(
			$url,
			array(
				'timeout'    => 30,
				'user-agent' => self::USERAGENT,
			)
		);

		if ( is_wp_error( $response ) || 200 !== wp_remote_retrieve_response_code( $response ) ) {
			return new WP_Error( 'desk_studio_font', 'Could not download the font file. Is the internet on?', array( 'status' => 502 ) );
		}

		$body = wp_remote_retrieve_body( $response );

		// A woff2 file starts with "wOF2".
		if ( 0 !== strpos( $body, 'wOF2' ) ) {
			return new WP_Error( 'desk_studio_font', 'The download was not a font file.', array( 'status' => 502 ) );
		}

		wp_mkdir_p( dirname( $path ) );

		if ( false === file_put_contents( $path, $body, LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_font', 'Could not save the font file in the theme.', array( 'status' => 500 ) );
		}

		return array(
			'file' => $file,
			'size' => strlen( $body ),
		);
	}

	/**
	 * Deletes every font file no font uses any more, and folders left empty.
	 *
	 * @param string[] $keep theme-relative files ('assets/fonts/inter/inter-400-normal.woff2')
	 */
	public function prune( array $keep ) {
		$dir = $this->dir();

		if ( ! is_dir( $dir ) ) {
			return;
		}

		$keep = array_flip( $keep );

		foreach ( glob( $dir . '/*', GLOB_ONLYDIR ) ?: array() as $folder ) {
			foreach ( glob( $folder . '/*.woff2' ) ?: array() as $path ) {
				$file = 'assets/fonts/' . basename( $folder ) . '/' . basename( $path );

				if ( ! isset( $keep[ $file ] ) ) {
					unlink( $path );
				}
			}

			if ( ! ( glob( $folder . '/*' ) ?: array() ) ) {
				rmdir( $folder );
			}
		}
	}

	private function get_json( $url ) {
		$response = wp_remote_get(
			$url,
			array(
				'timeout'    => 20,
				'user-agent' => self::USERAGENT,
			)
		);

		if ( is_wp_error( $response ) ) {
			return new WP_Error( 'desk_studio_font', 'Could not reach the font catalogue. Is the internet on?', array( 'status' => 502 ) );
		}

		$code = wp_remote_retrieve_response_code( $response );
		$data = json_decode( wp_remote_retrieve_body( $response ), true );

		if ( 404 === $code ) {
			return new WP_Error( 'desk_studio_font', 'That font is not in the catalogue.', array( 'status' => 404 ) );
		}

		if ( 200 !== $code || ! is_array( $data ) ) {
			return new WP_Error( 'desk_studio_font', 'The font catalogue answered with an error (' . $code . ').', array( 'status' => 502 ) );
		}

		return $data;
	}
}
