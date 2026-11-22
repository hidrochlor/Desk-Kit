( function ( ds ) {
	'use strict';

	// The Design view's maths: text and spacing steps, fluid sizes, corners, color shades,
	// contrast. The server does the same (Desk_Studio_Design_Scale) when it writes the files:
	// keep the two equal.
	//
	// Steps xs s m l xl 2xl: m = the base; up = times the ratio, down = divided by it. Phone and
	// desktop each have a base and a ratio; a step grows smoothly from 390 to 1280 px wide.
	// Steps below m use the phone ratio at both ends (small text and gaps do not shrink further
	// on big screens).
	class DesignScale {
		static VIEW_MIN = 390;
		static VIEW_MAX = 1280;
		// Step names by exponent (m = 0); a scale holds a range of them, [lowest, highest].
		static NAMES = { '-3': '2xs', '-2': 'xs', '-1': 's', 0: 'm', 1: 'l', 2: 'xl', 3: '2xl', 4: '3xl', 5: '4xl', 6: '5xl' };
		static LOWEST = -3;
		static HIGHEST = 6;

		// The named ratios design systems use (a custom one is allowed).
		static RATIOS = [
			[ 1.067, 'Minor second' ],
			[ 1.125, 'Major second' ],
			[ 1.2, 'Minor third' ],
			[ 1.25, 'Major third' ],
			[ 1.333, 'Perfect fourth' ],
			[ 1.414, 'Augmented fourth' ],
			[ 1.5, 'Perfect fifth' ],
			[ 1.618, 'Golden ratio' ],
		];

		static SECTION = [ 'm', 'l', 'xl' ];
		static SHADES = [ 'ultra-light', 'light', 'semi-light', 'medium', 'semi-dark', 'dark', 'ultra-dark' ];
		static SHADE_SHORT = [ 'UL', 'L', 'SL', 'M', 'SD', 'D', 'UD' ];
		static SHADOWS = [
			[ 's', '0 1px 3px', 1 ],
			[ 'm', '0 6px 16px', 1.25 ],
			[ 'l', '0 16px 40px', 1.5 ],
		];

		static round( value, digits = 2 ) {
			const f = Math.pow( 10, digits );
			return Math.round( value * f ) / f;
		}

		// 1.2500 -> "1.25" (as the server writes numbers).
		static num( value, digits = 4 ) {
			return String( Number( Number( value ).toFixed( digits ) ) );
		}

		// px -> '1rem', or 'clamp(…)' when phone and desktop differ (Desk_Studio_Design_Scale::fluid).
		static fluid( min, max ) {
			const lo = Number( min ) / 16;
			const hi = Number( max ) / 16;
			const num = DesignScale.num;

			if ( Math.abs( hi - lo ) < 0.0001 ) {
				return num( lo ) + 'rem';
			}

			const vmin = DesignScale.VIEW_MIN / 16;
			const vmax = DesignScale.VIEW_MAX / 16;
			const slope = ( hi - lo ) / ( vmax - vmin );

			return 'clamp(' + num( lo ) + 'rem, ' + num( lo - slope * vmin ) + 'rem + ' + num( slope * 100 ) + 'vw, ' + num( hi ) + 'rem)';
		}

		// A fluid value in px at a screen width.
		static at( min, max, width ) {
			const t = ( width - DesignScale.VIEW_MIN ) / ( DesignScale.VIEW_MAX - DesignScale.VIEW_MIN );
			const lo = Number( min ) || 0;
			const hi = Number( max ) || 0;

			return DesignScale.round( lo + ( hi - lo ) * Math.min( 1, Math.max( 0, t ) ), 1 );
		}

		// "16 → 18 px", or "16 px" when fixed.
		static range( min, max ) {
			const n = ( v ) => DesignScale.num( v, 1 );
			return Number( min ) === Number( max ) ? n( max ) + ' px' : n( min ) + ' → ' + n( max ) + ' px';
		}

		// [[exponent, name]] of a range.
		static names( range ) {
			const out = [];

			for ( let e = Number( range[ 0 ] ); e <= Number( range[ 1 ] ); e++ ) {
				out.push( [ e, DesignScale.NAMES[ e ] ] );
			}

			return out;
		}

		// "Perfect fourth" for 1.333, or null for a custom ratio.
		static ratioName( value ) {
			const found = DesignScale.RATIOS.find( ( [ r ] ) => Math.abs( r - Number( value ) ) < 0.0005 );
			return found ? found[ 1 ] : null;
		}

		static steps( base, ratio, range ) {
			return DesignScale.names( range ).map( ( [ e, slug ] ) => {
				const phone = base[ 0 ] * Math.pow( ratio[ 0 ], e );
				const desktop = base[ 1 ] * Math.pow( e < 0 ? ratio[ 0 ] : ratio[ 1 ], e );

				return { slug, e, min: DesignScale.round( Math.min( phone, desktop ) ), max: DesignScale.round( desktop ) };
			} );
		}

		static textSizes( scale ) {
			return DesignScale.steps( scale.text.base, scale.text.ratio, scale.text.range ).map( ( step ) => ( { ...step, name: step.slug.toUpperCase() } ) );
		}

		// space-xs..2xl, then section-space-m/l/xl (a step times the section multiplier).
		static space( scale ) {
			const steps = DesignScale.steps( scale.space.base, scale.space.ratio, scale.space.range );
			const sec = scale.space.section;
			const out = steps.map( ( step ) => ( { ...step, token: 'space-' + step.slug, name: step.slug.toUpperCase() } ) );

			DesignScale.SECTION.forEach( ( slug ) => {
				const step = steps.find( ( s ) => s.slug === slug );

				if ( ! step ) {
					return;
				}

				const min = DesignScale.round( step.min * sec[ 0 ] );
				const max = DesignScale.round( Math.max( min, step.max * sec[ 1 ] ) );

				out.push( { slug, min, max, token: 'section-space-' + slug, name: 'Section ' + slug.toUpperCase(), section: true } );
			} );

			return out;
		}

		static radii( scale ) {
			return DesignScale.names( scale.radius.range ).map( ( [ e, slug ] ) => ( { slug, e, px: DesignScale.round( scale.radius.base * Math.pow( scale.radius.ratio, e ), 1 ) } ) );
		}

		static rgb( hex ) {
			let h = String( hex || '' ).trim().replace( /^#/, '' );

			if ( ! /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test( h ) ) {
				return null;
			}

			if ( h.length === 3 ) {
				h = h.replace( /./g, ( c ) => c + c );
			}

			return [ 0, 2, 4 ].map( ( i ) => parseInt( h.slice( i, i + 2 ), 16 ) );
		}

		// The seven shades of a color: same hue and saturation, lightness from the ladder (%).
		static shades( hex, ladder ) {
			const rgb = DesignScale.rgb( hex );

			if ( ! rgb ) {
				return null;
			}

			const [ r, g, b ] = rgb.map( ( v ) => v / 255 );
			const max = Math.max( r, g, b );
			const min = Math.min( r, g, b );
			let h = 0;
			let s = 0;
			const l = ( max + min ) / 2;

			if ( max !== min ) {
				const d = max - min;

				s = l > 0.5 ? d / ( 2 - max - min ) : d / ( max + min );
				h = max === r ? ( g - b ) / d + ( g < b ? 6 : 0 ) : max === g ? ( b - r ) / d + 2 : ( r - g ) / d + 4;
				h *= 60;
			}

			return ladder.map( ( percent ) => {
				const light = percent / 100;
				const channel = ( n ) => {
					const k = ( n + h / 30 ) % 12;
					const a = s * Math.min( light, 1 - light );
					const c = light - a * Math.max( -1, Math.min( k - 3, 9 - k, 1 ) );

					return Math.round( 255 * c ).toString( 16 ).padStart( 2, '0' );
				};

				return '#' + channel( 0 ) + channel( 8 ) + channel( 4 );
			} );
		}

		// WCAG contrast ratio of two hex colors (1 to 21), null for a bad color.
		static contrast( a, b ) {
			const lum = ( hex ) => {
				const rgb = DesignScale.rgb( hex );

				if ( ! rgb ) {
					return null;
				}

				const [ r, g, bl ] = rgb.map( ( v ) => {
					const c = v / 255;
					return c <= 0.03928 ? c / 12.92 : Math.pow( ( c + 0.055 ) / 1.055, 2.4 );
				} );

				return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
			};
			const la = lum( a );
			const lb = lum( b );

			return la === null || lb === null ? null : ( Math.max( la, lb ) + 0.05 ) / ( Math.min( la, lb ) + 0.05 );
		}

		static rgba( hex, alpha ) {
			const rgb = DesignScale.rgb( hex ) || [ 0, 0, 0 ];
			return 'rgba(' + rgb.join( ', ' ) + ', ' + DesignScale.num( Math.min( 1, alpha ), 3 ) + ')';
		}

		static clone( value ) {
			return JSON.parse( JSON.stringify( value ) );
		}
	}

	ds.DesignScale = DesignScale;
} )( window.DeskStudio );
