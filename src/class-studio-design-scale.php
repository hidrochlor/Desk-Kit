<?php
/**
 * The Design view's scales: a few numbers that make every step of text, spacing, corners,
 * color shades and effects. Stored in the theme's design.json ("scale"). Anything missing is
 * the standard value below, so every new site starts with a whole design system and only the
 * numbers change per site.
 *
 * Text and spacing steps (xs s m l xl 2xl): m = the base; each step up multiplies by the ratio,
 * each step down divides by it. Phone and desktop each have a base and a ratio; a step grows
 * smoothly between 390 and 1280 px wide (CSS clamp). Steps below m use the phone ratio at both
 * ends, so small text and small gaps do not shrink further on big screens.
 *
 * The same maths runs in the browser for the board (assets/js/design-scale.js): keep them equal.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Design_Scale {

	const VIEW_MIN = 390;  // px: the phone value applies up to here
	const VIEW_MAX = 1280; // px: the desktop value applies from here
	const STEPS    = array(
		'xs'  => -2,
		's'   => -1,
		'm'   => 0,
		'l'   => 1,
		'xl'  => 2,
		'2xl' => 3,
	);
	const SECTION  = array( 'm', 'l', 'xl' );
	const SHADES   = array( 'ultra-light', 'light', 'semi-light', 'medium', 'semi-dark', 'dark', 'ultra-dark' );
	const RADII    = array(
		'xs' => -2,
		's'  => -1,
		'm'  => 0,
		'l'  => 1,
		'xl' => 2,
	);
	const SHADOWS  = array(
		's' => array( '0 1px 3px', 1 ),
		'm' => array( '0 6px 16px', 1.25 ),
		'l' => array( '0 16px 40px', 1.5 ),
	);

	// [group.key, min, max, words for an error, pair (phone/desktop)?]
	const NUMBERS = array(
		array( 'text.base', 8, 40, 'Text base size (px)', true ),
		array( 'text.ratio', 1, 2, 'Text ratio', true ),
		array( 'text.leading', 0.8, 3, 'Line height', true ),
		array( 'space.base', 2, 64, 'Spacing base (px)', true ),
		array( 'space.ratio', 1, 2.5, 'Spacing ratio', true ),
		array( 'space.section', 1, 10, 'Section multiplier', true ),
		array( 'layout.content', 320, 3000, 'Content width (px)', false ),
		array( 'layout.wide', 320, 4000, 'Wide width (px)', false ),
		array( 'layout.gutter', 0, 200, 'Side padding (px)', true ),
		array( 'radius.base', 0, 64, 'Corner base (px)', false ),
		array( 'radius.ratio', 1, 3, 'Corner ratio', false ),
		array( 'effects.border', 0, 10, 'Border width (px)', false ),
		array( 'effects.shadow', 0, 100, 'Shadow strength (%)', false ),
		array( 'effects.overlay', 0, 100, 'Overlay opacity (%)', false ),
		array( 'effects.speed', 0, 2000, 'Transition (ms)', false ),
	);

	const COLOR_REFS = array(
		'borderColor'  => 'Border color',
		'shadowColor'  => 'Shadow color',
		'overlayColor' => 'Overlay color',
	);

	/** The standard design system. */
	public static function defaults() {
		return array(
			'text'    => array(
				'base'    => array( 16, 18 ),
				'ratio'   => array( 1.2, 1.333 ),
				'leading' => array( 1.6, 1.15 ), // body, heading
			),
			'space'   => array(
				'base'    => array( 16, 24 ),
				'ratio'   => array( 1.3, 1.5 ),
				'section' => array( 3, 4 ),
			),
			'shades'  => array( 95, 85, 65, 50, 35, 25, 10 ),
			'layout'  => array(
				'content' => 1200,
				'wide'    => 1400,
				'gutter'  => array( 20, 32 ),
			),
			'radius'  => array(
				'base'  => 8,
				'ratio' => 1.5,
			),
			'effects' => array(
				'border'       => 1,
				'borderColor'  => 'primary-ultra-light',
				'shadow'       => 12,
				'shadowColor'  => 'primary',
				'overlay'      => 60,
				'overlayColor' => 'primary',
				'speed'        => 200,
			),
		);
	}

	/** A saved scale with the standard values filled in where something is missing (no checks). */
	public static function merge( $scale ) {
		$out = self::defaults();

		if ( ! is_array( $scale ) ) {
			return $out;
		}

		foreach ( $out as $group => $values ) {
			if ( ! isset( $scale[ $group ] ) || ! is_array( $scale[ $group ] ) ) {
				continue;
			}

			if ( 'shades' === $group ) {
				if ( count( $scale['shades'] ) === count( self::SHADES ) ) {
					$out['shades'] = array_map( 'floatval', array_values( $scale['shades'] ) );
				}
				continue;
			}

			foreach ( $values as $key => $default ) {
				if ( ! isset( $scale[ $group ][ $key ] ) ) {
					continue;
				}

				$value = $scale[ $group ][ $key ];

				if ( is_array( $default ) ) {
					$out[ $group ][ $key ] = is_array( $value ) && 2 === count( $value ) ? array_map( 'floatval', array_values( $value ) ) : $default;
				} elseif ( is_string( $default ) ) {
					$out[ $group ][ $key ] = (string) $value;
				} else {
					$out[ $group ][ $key ] = (float) $value;
				}
			}
		}

		return $out;
	}

	/**
	 * Checks a scale from the browser. $colors = the cleaned palette (color refs must exist).
	 *
	 * @return array|WP_Error
	 */
	public static function clean( $scale, $colors ) {
		$out = self::merge( $scale );

		foreach ( self::NUMBERS as list( $path, $min, $max, $words, $pair ) ) {
			list( $group, $key ) = explode( '.', $path );
			$raw                 = is_array( $scale ) && isset( $scale[ $group ][ $key ] ) ? $scale[ $group ][ $key ] : $out[ $group ][ $key ];
			$values              = $pair ? $raw : array( $raw );

			if ( ! is_array( $values ) || count( $values ) !== ( $pair ? 2 : 1 ) ) {
				return self::error( $words . ' needs a phone and a desktop value.' );
			}

			foreach ( $values as $value ) {
				if ( ! is_numeric( $value ) || $value < $min || $value > $max ) {
					return self::error( $words . ' goes from ' . $min . ' to ' . $max . '.' );
				}
			}

			$out[ $group ][ $key ] = $pair ? array_map( 'floatval', array_values( $values ) ) : (float) $values[0];
		}

		if ( $out['layout']['wide'] < $out['layout']['content'] ) {
			return self::error( 'The wide width is smaller than the content width.' );
		}

		$shades = is_array( $scale ) && isset( $scale['shades'] ) ? $scale['shades'] : $out['shades'];

		if ( ! is_array( $shades ) || count( $shades ) !== count( self::SHADES ) ) {
			return self::error( 'The shade ladder needs ' . count( self::SHADES ) . ' values.' );
		}

		foreach ( $shades as $value ) {
			if ( ! is_numeric( $value ) || $value < 0 || $value > 100 ) {
				return self::error( 'Shade lightness goes from 0 to 100 (%).' );
			}
		}

		$out['shades'] = array_map( 'floatval', array_values( $shades ) );
		$slugs         = array_column( $colors, 'slug' );

		foreach ( self::COLOR_REFS as $key => $words ) {
			$ref = $out['effects'][ $key ];

			if ( ! self::color_ref_ok( $ref, $slugs ) ) {
				// The standard ("primary") on a site without that color: the first color instead.
				$standard = self::defaults()['effects'][ $key ];

				if ( $ref === $standard && $slugs ) {
					$out['effects'][ $key ] = $slugs[0] . substr( $standard, strlen( 'primary' ) );
					continue;
				}

				return self::error( 'Effects: ' . strtolower( $words ) . ' "' . $ref . '" is not in Colors any more. Pick another.' );
			}
		}

		return $out;
	}

	private static function error( $message ) {
		return new WP_Error( 'desk_studio_design', $message, array( 'status' => 400 ) );
	}

	/** "primary" or "primary-ultra-light": a color, or one of its shades. */
	public static function color_ref_ok( $ref, $slugs ) {
		foreach ( $slugs as $slug ) {
			if ( $ref === $slug ) {
				return true;
			}

			foreach ( self::SHADES as $shade ) {
				if ( $ref === $slug . '-' . $shade ) {
					return true;
				}
			}
		}

		return false;
	}

	// ---- Maths ----

	private static function num( $value, $digits = 4 ) {
		$out = rtrim( rtrim( number_format( (float) $value, $digits, '.', '' ), '0' ), '.' );
		return '-0' === $out ? '0' : $out;
	}

	/** px -> '1rem', or 'clamp(1rem, 0.9rem + 0.4vw, 1.25rem)' when phone and desktop differ. */
	public static function fluid( $min, $max ) {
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

	/** { slug: [phone px, desktop px] } for xs..2xl. Phone is never above desktop. */
	public static function steps( $base, $ratio ) {
		$out = array();

		foreach ( self::STEPS as $slug => $e ) {
			$phone        = $base[0] * pow( $ratio[0], $e );
			$desktop      = $base[1] * pow( $e < 0 ? $ratio[0] : $ratio[1], $e );
			$out[ $slug ] = array( round( min( $phone, $desktop ), 2 ), round( $desktop, 2 ) );
		}

		return $out;
	}

	/** Text sizes: [{slug, name, min, max, size}] (px; size = the CSS value). */
	public static function text_sizes( $scale ) {
		$out = array();

		foreach ( self::steps( $scale['text']['base'], $scale['text']['ratio'] ) as $slug => $px ) {
			$out[] = array(
				'slug' => $slug,
				'name' => strtoupper( $slug ),
				'min'  => $px[0],
				'max'  => $px[1],
				'size' => self::fluid( $px[0], $px[1] ),
			);
		}

		return $out;
	}

	/** Spacing: [{token, name, min, max, css}]: space-xs..2xl, then section-space-m/l/xl. */
	public static function space( $scale ) {
		$steps = self::steps( $scale['space']['base'], $scale['space']['ratio'] );
		$sec   = $scale['space']['section'];
		$out   = array();

		foreach ( $steps as $slug => $px ) {
			$out[] = array(
				'token' => 'space-' . $slug,
				'slug'  => $slug,
				'name'  => strtoupper( $slug ),
				'min'   => $px[0],
				'max'   => $px[1],
				'css'   => self::fluid( $px[0], $px[1] ),
			);
		}

		foreach ( self::SECTION as $slug ) {
			$min   = round( $steps[ $slug ][0] * $sec[0], 2 );
			$max   = round( max( $min, $steps[ $slug ][1] * $sec[1] ), 2 );
			$out[] = array(
				'token' => 'section-space-' . $slug,
				'slug'  => $slug,
				'name'  => 'Section ' . strtoupper( $slug ),
				'min'   => $min,
				'max'   => $max,
				'css'   => self::fluid( $min, $max ),
			);
		}

		return $out;
	}

	/** Corners: { xs: px, ..., xl: px }. */
	public static function radii( $scale ) {
		$out = array();

		foreach ( self::RADII as $slug => $e ) {
			$out[ $slug ] = round( $scale['radius']['base'] * pow( $scale['radius']['ratio'], $e ), 1 );
		}

		return $out;
	}

	/** '#abc' -> [r, g, b] (0-255). */
	public static function rgb( $hex ) {
		$h = ltrim( (string) $hex, '#' );

		if ( 3 === strlen( $h ) ) {
			$h = $h[0] . $h[0] . $h[1] . $h[1] . $h[2] . $h[2];
		}

		return array( hexdec( substr( $h, 0, 2 ) ), hexdec( substr( $h, 2, 2 ) ), hexdec( substr( $h, 4, 2 ) ) );
	}

	/** The seven shades of a color: same hue and saturation, lightness from the ladder (%). */
	public static function shades( $hex, $ladder ) {
		list( $r, $g, $b ) = array_map( fn( $v ) => $v / 255, self::rgb( $hex ) );

		$max = max( $r, $g, $b );
		$min = min( $r, $g, $b );
		$h   = 0;
		$s   = 0;
		$l   = ( $max + $min ) / 2;

		if ( $max !== $min ) {
			$d = $max - $min;
			$s = $l > 0.5 ? $d / ( 2 - $max - $min ) : $d / ( $max + $min );

			if ( $max === $r ) {
				$h = ( $g - $b ) / $d + ( $g < $b ? 6 : 0 );
			} elseif ( $max === $g ) {
				$h = ( $b - $r ) / $d + 2;
			} else {
				$h = ( $r - $g ) / $d + 4;
			}

			$h *= 60;
		}

		$out = array();

		foreach ( self::SHADES as $i => $name ) {
			$lightness    = $ladder[ $i ] / 100;
			$channel      = function ( $n ) use ( $h, $s, $lightness ) {
				$k = fmod( $n + $h / 30, 12 );
				$a = $s * min( $lightness, 1 - $lightness );
				$c = $lightness - $a * max( -1, min( $k - 3, 9 - $k, 1 ) );
				return str_pad( dechex( (int) round( 255 * $c ) ), 2, '0', STR_PAD_LEFT );
			};
			$out[ $name ] = '#' . $channel( 0 ) . $channel( 8 ) . $channel( 4 );
		}

		return $out;
	}

	// ---- What Save writes ----

	/** theme.json spacingSizes (the block editor's spacing steps). */
	public static function theme_spacing( $scale ) {
		$out = array();

		foreach ( self::space( $scale ) as $row ) {
			if ( 0 === strpos( $row['token'], 'space-' ) ) {
				$out[] = array(
					'slug' => $row['slug'],
					'name' => $row['name'],
					'size' => $row['css'],
				);
			}
		}

		return $out;
	}

	private static function scss_value( $css ) {
		return 0 === strpos( $css, 'clamp' ) ? 'unquote("' . $css . '")' : $css;
	}

	/**
	 * The generated SCSS for everything the scale makes, as [variables, :root lines].
	 * $colors = cleaned palette.
	 */
	public static function scss( $scale, $colors ) {
		$vars = array();
		$root = array();
		$add  = function ( $name, $value, $comment = '' ) use ( &$vars, &$root ) {
			$vars[] = '$' . $name . ': ' . $value . ';' . ( $comment ? ' // ' . $comment : '' );
			$root[] = "\t--" . $name . ': #{$' . $name . '};';
		};
		$head = function ( $text ) use ( &$vars, &$root ) {
			$vars[] = '';
			$vars[] = '// ' . $text;
		};

		$head( 'Line heights: body text, headings.' );
		$add( 'leading-body', self::num( $scale['text']['leading'][0], 3 ) );
		$add( 'leading-heading', self::num( $scale['text']['leading'][1], 3 ) );

		$head( 'Spacing: gaps, padding, margins (xs-2xl; m = the base). section-space-*: above and below a section.' );

		foreach ( self::space( $scale ) as $row ) {
			$add( $row['token'], self::scss_value( $row['css'] ), self::num( $row['min'], 1 ) . ' -> ' . self::num( $row['max'], 1 ) . ' px' );
		}

		$head( 'Layout: max widths of the content and of wide blocks; side padding of the page.' );
		$add( 'content-width', self::num( $scale['layout']['content'] ) . 'px' );
		$add( 'wide-width', self::num( $scale['layout']['wide'] ) . 'px' );
		$add( 'gutter', self::scss_value( self::fluid( $scale['layout']['gutter'][0], $scale['layout']['gutter'][1] ) ), self::num( $scale['layout']['gutter'][0], 1 ) . ' -> ' . self::num( $scale['layout']['gutter'][1], 1 ) . ' px' );

		$head( 'Corners (border-radius). radius-full: pills and circles.' );

		foreach ( self::radii( $scale ) as $slug => $px ) {
			$add( 'radius-' . $slug, self::num( $px, 1 ) . 'px' );
		}

		$add( 'radius-full', '999px' );

		$fx     = $scale['effects'];
		$alpha  = $fx['shadow'] / 100;
		$shadow = '$color-' . $fx['shadowColor'];

		$head( 'Effects: border, shadows (s m l), the dark layer over images, the speed of hovers.' );
		$add( 'border-width', self::num( $fx['border'], 1 ) . 'px' );
		$add( 'border-color', '$color-' . $fx['borderColor'] );
		$add( 'border', '$border-width solid $border-color' );

		foreach ( self::SHADOWS as $slug => list( $geometry, $factor ) ) {
			$add( 'shadow-' . $slug, $geometry . ' rgba(' . $shadow . ', ' . self::num( min( 1, $alpha * $factor ), 3 ) . ')' );
		}

		$add( 'overlay', 'rgba($color-' . $fx['overlayColor'] . ', ' . self::num( $fx['overlay'] / 100, 3 ) . ')' );
		$add( 'transition', self::num( $fx['speed'] ) . 'ms ease' );

		return array( $vars, $root );
	}

	/** $color-x and its seven shades, as [variables, :root lines]. */
	public static function color_scss( $colors, $ladder ) {
		$vars = array();
		$root = array();

		foreach ( $colors as $c ) {
			$vars[] = '$color-' . $c['slug'] . ': ' . $c['color'] . ';';
			$root[] = "\t--color-" . $c['slug'] . ': #{$color-' . $c['slug'] . '};';

			foreach ( self::shades( $c['color'], $ladder ) as $name => $hex ) {
				$vars[] = '$color-' . $c['slug'] . '-' . $name . ': ' . $hex . ';';
				$root[] = "\t--color-" . $c['slug'] . '-' . $name . ': #{$color-' . $c['slug'] . '-' . $name . '};';
			}
		}

		return array( $vars, $root );
	}
}
