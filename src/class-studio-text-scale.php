<?php
/**
 * The Design view's Text menu: text sizes (a scale of steps) and text styles.
 *
 * Sizes: each step has a phone size and a desktop size (px). Equal = a fixed size; different = it
 * grows smoothly between 390 and 1280 px wide (CSS clamp). They live in theme.json fontSizes
 * (so the block editor offers them) and become $text-{step} / var(--text-{step}).
 *
 * Styles: a named mix of font, size step, weight, line height, letter spacing and capitals.
 * Each becomes an SCSS mixin (@include text-{name}). Styles named h1..h6 and body are also the
 * site's defaults for those elements (:where(h1) {...}: no specificity, so any part's own SCSS
 * still wins). theme.json has no place for them, so they live in the theme's design.json.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Text_Scale {

	const DESIGN_JSON = 'themes/desk-theme/design.json';
	const VIEW_MIN    = 390;  // px: the phone size applies up to here
	const VIEW_MAX    = 1280; // px: the desktop size applies from here
	const ELEMENTS    = array( 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body' );
	const SLUG        = '/^[a-z0-9][a-z0-9-]{0,30}$/';

	private function design_file() {
		return WP_CONTENT_DIR . '/' . self::DESIGN_JSON;
	}

	// ---- Sizes ----

	private static function num( $value, $digits = 4 ) {
		$out = rtrim( rtrim( number_format( (float) $value, $digits, '.', '' ), '0' ), '.' );
		return '-0' === $out ? '0' : $out;
	}

	/** px -> the CSS value: '1rem' or 'clamp(1.25rem, 1.1404rem + 0.4494vw, 1.5rem)'. */
	public static function size_css( $min, $max ) {
		$min = (float) $min / 16;
		$max = (float) $max / 16;

		if ( abs( $max - $min ) < 0.0001 ) {
			return self::num( $min ) . 'rem';
		}

		$vmin  = self::VIEW_MIN / 16;
		$vmax  = self::VIEW_MAX / 16;
		$slope = ( $max - $min ) / ( $vmax - $vmin );
		$base  = $min - $slope * $vmin;

		return 'clamp(' . self::num( $min ) . 'rem, ' . self::num( $base ) . 'rem + ' . self::num( $slope * 100 ) . 'vw, ' . self::num( $max ) . 'rem)';
	}

	/** The reverse: [min px, max px], or null for a value Studio did not write. */
	public static function parse_size( $css ) {
		$css = trim( (string) $css );

		if ( preg_match( '/^([\d.]+)rem$/', $css, $m ) ) {
			return array( round( $m[1] * 16, 2 ), round( $m[1] * 16, 2 ) );
		}

		if ( preg_match( '/^([\d.]+)px$/', $css, $m ) ) {
			return array( (float) $m[1], (float) $m[1] );
		}

		if ( preg_match( '/^clamp\(\s*([\d.]+)rem\s*,.*,\s*([\d.]+)rem\s*\)$/', $css, $m ) ) {
			return array( round( $m[1] * 16, 2 ), round( $m[2] * 16, 2 ) );
		}

		return null;
	}

	/** theme.json fontSizes -> [{slug, name, min, max}] (sizes in px). */
	public function read_sizes( $theme ) {
		$out = array();

		foreach ( (array) ( $theme['settings']['typography']['fontSizes'] ?? array() ) as $size ) {
			$px = self::parse_size( $size['size'] ?? '' );

			if ( $px && isset( $size['slug'] ) ) {
				$out[] = array(
					'slug' => (string) $size['slug'],
					'name' => (string) ( $size['name'] ?? $size['slug'] ),
					'min'  => $px[0],
					'max'  => $px[1],
				);
			}
		}

		return $out;
	}

	/** @return array|WP_Error [{slug, name, min, max, size}] */
	public function clean_sizes( $sizes ) {
		if ( ! is_array( $sizes ) ) {
			return array();
		}

		$out  = array();
		$seen = array();

		foreach ( $sizes as $row ) {
			$slug = isset( $row['slug'] ) ? (string) $row['slug'] : '';
			$name = isset( $row['name'] ) ? trim( wp_strip_all_tags( (string) $row['name'] ) ) : '';
			$min  = isset( $row['min'] ) ? (float) $row['min'] : 0;
			$max  = isset( $row['max'] ) ? (float) $row['max'] : 0;

			if ( ! preg_match( self::SLUG, $slug ) ) {
				return new WP_Error( 'desk_studio_design', 'Size names for code must be lowercase letters, numbers and dashes.', array( 'status' => 400 ) );
			}

			if ( $min < 6 || $max < 6 || $min > 400 || $max > 400 ) {
				return new WP_Error( 'desk_studio_design', 'Size "' . $slug . '": sizes go from 6 to 400 px.', array( 'status' => 400 ) );
			}

			if ( $min > $max ) {
				return new WP_Error( 'desk_studio_design', 'Size "' . $slug . '": the phone size is bigger than the desktop size.', array( 'status' => 400 ) );
			}

			if ( isset( $seen[ $slug ] ) ) {
				return new WP_Error( 'desk_studio_design', 'Two sizes use the code name "' . $slug . '".', array( 'status' => 400 ) );
			}

			$seen[ $slug ] = true;
			$out[]         = array(
				'slug' => $slug,
				'name' => '' !== $name ? $name : strtoupper( $slug ),
				'min'  => round( $min, 2 ),
				'max'  => round( $max, 2 ),
				'size' => self::size_css( $min, $max ),
			);
		}

		return $out;
	}

	/** For theme.json: only what WordPress reads. */
	public static function theme_sizes( $sizes ) {
		return array_map(
			fn( $s ) => array(
				'slug' => $s['slug'],
				'name' => $s['name'],
				'size' => $s['size'],
			),
			$sizes
		);
	}

	// ---- Styles ----

	public function read_styles() {
		$file = $this->design_file();
		$data = is_file( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : null;

		return is_array( $data['textStyles'] ?? null ) ? array_values( $data['textStyles'] ) : array();
	}

	/**
	 * @param array $styles
	 * @param array $sizes  cleaned sizes (a style's size must be one of them)
	 * @param array $fonts  cleaned fonts (a style's font must be one of them)
	 * @return array|WP_Error
	 */
	public function clean_styles( $styles, $sizes, $fonts ) {
		if ( ! is_array( $styles ) ) {
			return array();
		}

		$size_slugs = array_column( $sizes, 'slug' );
		$font_slugs = array_column( $fonts, 'slug' );
		$out        = array();
		$seen       = array();

		foreach ( $styles as $row ) {
			$slug    = isset( $row['slug'] ) ? (string) $row['slug'] : '';
			$name    = isset( $row['name'] ) ? trim( wp_strip_all_tags( (string) $row['name'] ) ) : '';
			$font    = isset( $row['font'] ) ? (string) $row['font'] : '';
			$size    = isset( $row['size'] ) ? (string) $row['size'] : '';
			$weight  = isset( $row['weight'] ) ? (string) $row['weight'] : '';
			$line    = isset( $row['lineHeight'] ) ? trim( (string) $row['lineHeight'] ) : '';
			$spacing = isset( $row['letterSpacing'] ) ? trim( (string) $row['letterSpacing'] ) : '';
			$label   = '"' . ( '' !== $name ? $name : $slug ) . '"';

			if ( ! preg_match( self::SLUG, $slug ) ) {
				return new WP_Error( 'desk_studio_design', 'Text style names for code must be lowercase letters, numbers and dashes.', array( 'status' => 400 ) );
			}

			if ( isset( $seen[ $slug ] ) ) {
				return new WP_Error( 'desk_studio_design', 'Two text styles use the code name "' . $slug . '".', array( 'status' => 400 ) );
			}

			if ( '' !== $font && ! in_array( $font, $font_slugs, true ) ) {
				return new WP_Error( 'desk_studio_design', 'Text style ' . $label . ' uses a font that no longer exists (' . $font . ').', array( 'status' => 400 ) );
			}

			if ( '' !== $size && ! in_array( $size, $size_slugs, true ) ) {
				return new WP_Error( 'desk_studio_design', 'Text style ' . $label . ' uses a size that no longer exists (' . $size . ').', array( 'status' => 400 ) );
			}

			if ( '' !== $weight && ! preg_match( '/^[1-9]00$/', $weight ) ) {
				return new WP_Error( 'desk_studio_design', 'Text style ' . $label . ': weight is 100 to 900.', array( 'status' => 400 ) );
			}

			if ( '' !== $line && ( ! is_numeric( $line ) || $line < 0.5 || $line > 3 ) ) {
				return new WP_Error( 'desk_studio_design', 'Text style ' . $label . ': line height is a number from 0.5 to 3, e.g. 1.5.', array( 'status' => 400 ) );
			}

			if ( '' !== $spacing && ( ! is_numeric( $spacing ) || $spacing < -0.2 || $spacing > 0.5 ) ) {
				return new WP_Error( 'desk_studio_design', 'Text style ' . $label . ': letter spacing is from -0.2 to 0.5 (em), e.g. -0.02.', array( 'status' => 400 ) );
			}

			$seen[ $slug ] = true;
			$out[]         = array(
				'slug'          => $slug,
				'name'          => '' !== $name ? $name : $slug,
				'font'          => $font,
				'size'          => $size,
				'weight'        => $weight,
				'lineHeight'    => '' === $line ? '' : self::num( $line, 3 ),
				'letterSpacing' => '' === $spacing ? '' : self::num( $spacing, 3 ),
				'uppercase'     => ! empty( $row['uppercase'] ),
			);
		}

		foreach ( $out as $style ) {
			if ( in_array( $style['slug'], $size_slugs, true ) ) {
				return new WP_Error( 'desk_studio_design', 'A size and a text style are both called "' . $style['slug'] . '". Rename one.', array( 'status' => 400 ) );
			}
		}

		return $out;
	}

	public function write_styles( $styles ) {
		$file = $this->design_file();
		$data = is_file( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : array();
		$data = is_array( $data ) ? $data : array();

		$data['_note']      = 'Written by Studio > Design (text styles). Edit there.';
		$data['textStyles'] = $styles;

		$json = wp_json_encode( $data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n";

		if ( is_file( $file ) && file_get_contents( $file ) === $json ) {
			return true;
		}

		return false !== file_put_contents( $file, $json );
	}

	// ---- SCSS ----

	/** Lines for the generated block: variables, then mixins. */
	// A clamp() goes in as text (unquote): Sass would try to add its rem and vw and fail.
	public function scss_vars( $sizes ) {
		return array_map( fn( $s ) => '$text-' . $s['slug'] . ': ' . ( 0 === strpos( $s['size'], 'clamp' ) ? 'unquote("' . $s['size'] . '")' : $s['size'] ) . ';', $sizes );
	}

	public function scss_root( $sizes ) {
		return array_map( fn( $s ) => "\t--text-" . $s['slug'] . ': #{$text-' . $s['slug'] . '};', $sizes );
	}

	public static function declarations( $style ) {
		$out = array();

		if ( '' !== $style['font'] ) {
			$out[] = 'font-family: $font-' . $style['font'] . ';';
		}

		if ( '' !== $style['size'] ) {
			$out[] = 'font-size: $text-' . $style['size'] . ';';
		}

		if ( '' !== $style['weight'] ) {
			$out[] = 'font-weight: ' . $style['weight'] . ';';
		}

		if ( '' !== $style['lineHeight'] ) {
			$out[] = 'line-height: ' . $style['lineHeight'] . ';';
		}

		if ( '' !== $style['letterSpacing'] ) {
			$out[] = 'letter-spacing: ' . ( '0' === $style['letterSpacing'] ? '0' : $style['letterSpacing'] . 'em' ) . ';';
		}

		if ( $style['uppercase'] ) {
			$out[] = 'text-transform: uppercase;';
		}

		return $out;
	}

	public function scss_mixins( $styles ) {
		$lines = array();

		foreach ( $styles as $style ) {
			$lines[] = '@mixin text-' . $style['slug'] . ' {';

			foreach ( self::declarations( $style ) as $line ) {
				$lines[] = "\t" . $line;
			}

			$lines[] = '}';
		}

		return $lines;
	}

	/** Site defaults: h1..h6 and body take the style of the same name. No specificity. */
	public function scss_elements( $styles ) {
		$lines = array();

		foreach ( $styles as $style ) {
			if ( in_array( $style['slug'], self::ELEMENTS, true ) && self::declarations( $style ) ) {
				$lines[] = ':where(' . $style['slug'] . ') {';
				$lines[] = "\t@include text-" . $style['slug'] . ';';
				$lines[] = '}';
			}
		}

		return $lines;
	}

	// ---- Sizes typed straight into the SCSS ----

	/**
	 * Every font-size in the part/component SCSS that is not a token: value => {count, files, px}.
	 * px = its desktop size (a clamp's largest value), null for relative sizes (em, %).
	 */
	public function typed( $dir ) {
		$out = array();

		foreach ( glob( $dir . '/components/_*.scss' ) ?: array() as $file ) {
			$text = (string) file_get_contents( $file );

			if ( ! preg_match_all( '/(?<![\w-])font-size\s*:\s*([^;{}]+);/', $text, $matches ) ) {
				continue;
			}

			foreach ( $matches[1] as $value ) {
				$value = trim( $value );

				if ( preg_match( '/\$text-|var\(--text-|var\(--wp--preset--font-size/', $value ) ) {
					continue;
				}

				if ( ! isset( $out[ $value ] ) ) {
					$out[ $value ] = array(
						'value' => $value,
						'count' => 0,
						'files' => array(),
						'px'    => self::desktop_px( $value ),
					);
				}

				++$out[ $value ]['count'];
				$out[ $value ]['files'][ basename( $file ) ] = true;
			}
		}

		$out = array_values( $out );

		foreach ( $out as $i => $row ) {
			$out[ $i ]['files'] = array_keys( $row['files'] );
		}

		usort( $out, fn( $a, $b ) => ( $b['px'] ?? 0 ) <=> ( $a['px'] ?? 0 ) );

		return $out;
	}

	/** '0.85rem' -> 13.6; 'clamp(2rem, 5vw, 3rem)' -> 48; '0.6em' -> null. */
	public static function desktop_px( $value ) {
		if ( preg_match( '/^clamp\(.*,\s*([\d.]+)(rem|px)\s*\)$/', $value, $m ) ) {
			return 'rem' === $m[2] ? (float) $m[1] * 16 : (float) $m[1];
		}

		if ( preg_match( '/^([\d.]+)(rem|px)$/', $value, $m ) ) {
			return 'rem' === $m[2] ? (float) $m[1] * 16 : (float) $m[1];
		}

		return null;
	}

	/**
	 * Writes `font-size: $text-{slug}` wherever `font-size: {value}` is typed, in the part and
	 * component SCSS files. Files in $skip (unsaved in Studio's panes) are left alone.
	 *
	 * @return array {changed:[file], skipped:[file], count}
	 */
	public function replace( $dir, $value, $slug, $skip ) {
		$value   = trim( (string) $value );
		$changed = array();
		$skipped = array();
		$count   = 0;
		$skip    = array_map( 'basename', is_array( $skip ) ? $skip : array() );

		if ( '' === $value || ! preg_match( self::SLUG, (string) $slug ) ) {
			return new WP_Error( 'desk_studio_design', 'Pick a size to use.', array( 'status' => 400 ) );
		}

		$pattern = '/((?<![\w-])font-size\s*:\s*)' . preg_quote( $value, '/' ) . '\s*;/';

		foreach ( glob( $dir . '/components/_*.scss' ) ?: array() as $file ) {
			$text = (string) file_get_contents( $file );
			$n    = preg_match_all( $pattern, $text );

			if ( ! $n ) {
				continue;
			}

			if ( in_array( basename( $file ), $skip, true ) ) {
				$skipped[] = basename( $file );
				continue;
			}

			$text = preg_replace( $pattern, '${1}$text-' . $slug . ';', $text );

			if ( false === file_put_contents( $file, $text ) ) {
				return new WP_Error( 'desk_studio_design', 'Could not write ' . basename( $file ) . '.', array( 'status' => 500 ) );
			}

			$changed[] = basename( $file );
			$count    += $n;
		}

		return array(
			'changed' => $changed,
			'skipped' => $skipped,
			'count'   => $count,
		);
	}
}
