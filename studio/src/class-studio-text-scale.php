<?php
/**
 * The Design view's Text menu: text sizes and text styles.
 *
 * Sizes: the steps xs..2xl come from the text scale (base size and ratio, Desk_Studio_Design_Scale).
 * They live in theme.json fontSizes (so the block editor offers them) and become
 * $text-{step} / var(--text-{step}).
 *
 * Styles: a named mix of font, size step, weight, line height, letter spacing and capitals.
 * Each becomes an SCSS mixin (@include text-{name}). Styles named h1..h6 and body are also the
 * site's defaults for those elements (:where(h1) {...}: no specificity, so any part's own SCSS
 * still wins). theme.json has no place for them, so they live in the theme's design.json.
 * Line height can be a number or "body"/"heading": the scale's line heights ($leading-x).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Text_Scale {

	const ELEMENTS = array( 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body' );
	const SLUG     = '/^[a-z0-9][a-z0-9-]{0,30}$/';
	const LEADING  = array( 'body', 'heading' );

	// The standard styles: [slug, name, font role, size, weight, line height, letter spacing].
	const STANDARD = array(
		array( 'h1', 'Heading 1', 'heading', '2xl', '700', 'heading', '-0.02' ),
		array( 'h2', 'Heading 2', 'heading', 'xl', '700', 'heading', '-0.01' ),
		array( 'body', 'Body', 'body', 'm', '400', 'body', '' ),
	);

	private static function num( $value, $digits = 4 ) {
		$out = rtrim( rtrim( number_format( (float) $value, $digits, '.', '' ), '0' ), '.' );
		return '-0' === $out ? '0' : $out;
	}

	/** The standard h1, h2 and body, with the fonts this site has (heading/body, else the first). */
	public static function standard_styles( $fonts ) {
		$slugs = array_column( $fonts, 'slug' );
		$out   = array();

		foreach ( self::STANDARD as list( $slug, $name, $role, $size, $weight, $line, $spacing ) ) {
			$out[] = array(
				'slug'          => $slug,
				'name'          => $name,
				'font'          => in_array( $role, $slugs, true ) ? $role : (string) ( $slugs[0] ?? '' ),
				'size'          => $size,
				'weight'        => $weight,
				'lineHeight'    => $line,
				'letterSpacing' => $spacing,
				'uppercase'     => false,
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

			if ( '' !== $line && ! in_array( $line, self::LEADING, true ) && ( ! is_numeric( $line ) || $line < 0.5 || $line > 3 ) ) {
				return new WP_Error( 'desk_studio_design', 'Text style ' . $label . ': line height is body, heading or a number from 0.5 to 3, e.g. 1.5.', array( 'status' => 400 ) );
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
				'lineHeight'    => '' === $line || in_array( $line, self::LEADING, true ) ? $line : self::num( $line, 3 ),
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

	// ---- SCSS ----

	/** Lines for the generated block: variables, then mixins. */
	// A clamp() goes in as text (unquote): Sass would try to add its rem and vw and fail.
	public function scss_vars( $sizes ) {
		return array_map( fn( $s ) => '$text-' . $s['slug'] . ': ' . ( 0 === strpos( $s['size'], 'clamp' ) ? 'unquote("' . $s['size'] . '")' : $s['size'] ) . '; // ' . self::num( $s['min'], 1 ) . ' -> ' . self::num( $s['max'], 1 ) . ' px', $sizes );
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
			$out[] = 'line-height: ' . ( in_array( $style['lineHeight'], self::LEADING, true ) ? '$leading-' . $style['lineHeight'] : $style['lineHeight'] ) . ';';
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
