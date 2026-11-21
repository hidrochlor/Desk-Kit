( function ( ds ) {
	'use strict';

	function el( tag, className, text ) {
		const node = document.createElement( tag );

		if ( className ) {
			node.className = className;
		}

		if ( text !== undefined ) {
			node.textContent = text;
		}

		return node;
	}

	// The Design view's Text menu: text sizes (steps), text styles, and the sizes typed straight
	// into the SCSS (each can be swapped for a step).
	//
	// A size has a phone size and a desktop size in px: equal = fixed, different = it grows
	// smoothly between 390 and 1280 px wide. A style mixes font, size, weight, line height,
	// letter spacing and capitals; styles called h1-h6 and body are also the site's defaults.
	class TextFields {
		static VIEW_MIN = 390;
		static VIEW_MAX = 1280;
		static ELEMENTS = [ 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body' ];

		// The standard set (phone px, desktop px), close to the sizes the theme already uses.
		static STARTER_SIZES = [
			[ 'xs', 'XS', 12, 12 ],
			[ 'sm', 'Small', 14, 14 ],
			[ 'base', 'Base', 16, 17 ],
			[ 'lg', 'Large', 18, 20 ],
			[ 'xl', 'XL', 20, 24 ],
			[ '2xl', '2XL', 24, 30 ],
			[ '3xl', '3XL', 28, 40 ],
			[ '4xl', '4XL', 34, 52 ],
			[ '5xl', '5XL', 40, 72 ],
		];

		// [slug, name, font role, size, weight, line height, letter spacing, capitals]
		static STARTER_STYLES = [
			[ 'h1', 'Heading 1', 'heading', '5xl', '700', '1.05', '-0.02', false ],
			[ 'h2', 'Heading 2', 'heading', '4xl', '700', '1.1', '-0.02', false ],
			[ 'h3', 'Heading 3', 'heading', '3xl', '700', '1.15', '-0.01', false ],
			[ 'h4', 'Heading 4', 'heading', '2xl', '600', '1.2', '', false ],
			[ 'h5', 'Heading 5', 'heading', 'xl', '600', '1.3', '', false ],
			[ 'h6', 'Heading 6', 'heading', 'lg', '600', '1.4', '', false ],
			[ 'body', 'Body', 'body', 'base', '400', '1.6', '', false ],
			[ 'lead', 'Lead', 'body', 'xl', '400', '1.6', '', false ],
			[ 'small', 'Small', 'body', 'sm', '400', '1.5', '', false ],
			[ 'label', 'Label', 'body', 'xs', '600', '', '0.12', true ],
		];

		static num( value, digits = 4 ) {
			return String( Number( Number( value ).toFixed( digits ) ) );
		}

		// The same CSS value the server writes (Desk_Studio_Text_Scale::size_css).
		static sizeCss( min, max ) {
			const lo = Number( min ) / 16;
			const hi = Number( max ) / 16;

			if ( Math.abs( hi - lo ) < 0.0001 ) {
				return TextFields.num( lo ) + 'rem';
			}

			const vmin = TextFields.VIEW_MIN / 16;
			const vmax = TextFields.VIEW_MAX / 16;
			const slope = ( hi - lo ) / ( vmax - vmin );

			return 'clamp(' + TextFields.num( lo ) + 'rem, ' + TextFields.num( lo - slope * vmin ) + 'rem + ' + TextFields.num( slope * 100 ) + 'vw, ' + TextFields.num( hi ) + 'rem)';
		}

		static px( value ) {
			return TextFields.num( value, 1 ) + ' px';
		}

		static sizeLabel( size ) {
			return Number( size.min ) === Number( size.max ) ? TextFields.px( size.max ) : TextFields.num( size.min, 1 ) + ' → ' + TextFields.px( size.max );
		}

		// The CSS of a style, written out (the preview measures it; the list draws its sample).
		static styleCss( style, view ) {
			const css = {};
			const font = view.rows.fonts.find( ( row ) => view.slugOf( row ) === style.font );
			const size = view.rows.sizes.find( ( row ) => view.slugOf( row ) === style.size );

			if ( font ) {
				css.fontFamily = ds.FontFields.stackOf( font );
			}

			if ( size ) {
				css.fontSize = TextFields.sizeCss( size.min, size.max );
			}

			if ( style.weight ) {
				css.fontWeight = style.weight;
			}

			if ( style.lineHeight ) {
				css.lineHeight = style.lineHeight;
			}

			if ( style.letterSpacing ) {
				css.letterSpacing = style.letterSpacing + 'em';
			}

			if ( style.uppercase ) {
				css.textTransform = 'uppercase';
			}

			return css;
		}

		constructor( view ) {
			this.view = view;
		}

		// ---- A size ----

		sizeFields( row ) {
			const view = this.view;
			const box = el( 'div', 'ds-fontfields' );
			const css = el( 'code', 'ds-tokens__codeline' );
			const paint = () => {
				css.textContent = TextFields.sizeCss( row.min || 16, row.max || 16 );
			};
			const field = ( key, label, help ) => {
				const input = view.textField( String( row[ key ] ?? '' ), '16', ( value ) => {
					row[ key ] = value === '' ? '' : Number( value );
					paint();
				} );

				input.inputMode = 'decimal';
				return view.fieldRow( key === 'min' ? '▯' : '▭', label, input, help );
			};

			box.append(
				field( 'min', 'Phone (px)', 'At 390 px wide and below.' ),
				field( 'max', 'Desktop (px)', 'At 1280 px wide and above. Different from phone = it grows smoothly in between.' ),
				view.fieldRow( '=', 'CSS', css )
			);
			paint();
			return box;
		}

		// ---- A style ----

		styleFields( row ) {
			const view = this.view;
			const box = el( 'div', 'ds-fontfields' );
			const dropdown = ( key, options, mark, label, help ) => {
				const dd = new ds.Dropdown( {
					className: 'ds-tokens__dd',
					options,
					value: row[ key ] || '',
					onChange: ( value ) => {
						row[ key ] = value;
						view.changed();

						// Another font has other weights with files: draw the weight list again.
						if ( key === 'font' ) {
							view.render();
						}
					},
				} );

				return view.fieldRow( mark, label, dd.el, help );
			};
			const fonts = [ { value: '', label: 'Not set (inherits)' } ].concat( view.rows.fonts.map( ( font ) => ( { value: view.slugOf( font ), label: font.name || view.slugOf( font ) } ) ) );
			const sizes = [ { value: '', label: 'Not set (inherits)' } ].concat( view.rows.sizes.map( ( size ) => ( { value: view.slugOf( size ), label: ( size.name || view.slugOf( size ) ) + ' · ' + TextFields.sizeLabel( size ) } ) ) );
			const font = view.rows.fonts.find( ( f ) => view.slugOf( f ) === row.font );
			const hosted = font && font.family ? [ ...new Set( font.faces.map( ( face ) => face.weight ) ) ] : null;
			const weights = [ { value: '', label: 'Not set (inherits)' } ].concat(
				[ 100, 200, 300, 400, 500, 600, 700, 800, 900 ].map( ( w ) => ( {
					value: String( w ),
					label: w + ' · ' + ds.FontFields.WEIGHTS[ w ] + ( hosted && ! hosted.includes( String( w ) ) ? ' (no file: the browser fakes it)' : '' ),
				} ) )
			);
			const text = ( key, placeholder, mark, label, help ) => view.fieldRow( mark, label, view.textField( row[ key ] || '', placeholder, ( value ) => ( row[ key ] = value ) ), help );
			const caps = el( 'label', 'ds-props__check' );
			const check = el( 'input' );

			check.type = 'checkbox';
			check.checked = Boolean( row.uppercase );
			check.addEventListener( 'change', () => {
				row.uppercase = check.checked;
				view.changed();
			} );
			caps.append( check, el( 'span', '', 'All capitals' ) );

			const slug = view.slugOf( row );
			const element = TextFields.ELEMENTS.includes( slug );

			box.append(
				dropdown( 'font', fonts, 'F', 'Font' ),
				dropdown( 'size', sizes, 'S', 'Size' ),
				dropdown( 'weight', weights, 'W', 'Weight', hosted ? 'Weights with a file are the ones ticked in Fonts.' : '' ),
				text( 'lineHeight', '1.5', '↕', 'Line height', 'A number: 1.5 = one and a half times the size.' ),
				text( 'letterSpacing', '0', '↔', 'Letter spacing (em)', 'e.g. -0.02 for big headings, 0.1 for small capitals.' ),
				view.fieldRow( 'A', 'Capitals', caps ),
				el( 'p', 'ds-props__help ds-tokens__stylenote', element ? 'Also the site\'s default for every <' + slug + '>. A part\'s own SCSS still wins.' : 'Use it in a part\'s SCSS: @include text-' + ( slug || 'name' ) + ';' )
			);

			return box;
		}

		// ---- Starters ----

		starterSizes() {
			const view = this.view;

			TextFields.STARTER_SIZES.forEach( ( [ slug, name, min, max ] ) => {
				if ( ! view.rows.sizes.some( ( row ) => view.slugOf( row ) === slug ) ) {
					view.rows.sizes.push( { key: view.newKey(), list: 'sizes', slug, saved: false, fixed: true, name, min, max } );
				}
			} );
		}

		starterStyles() {
			const view = this.view;
			const fonts = view.rows.fonts.map( ( row ) => view.slugOf( row ) );
			const pickFont = ( role ) => ( fonts.includes( role ) ? role : fonts[ 0 ] || '' );

			if ( ! view.rows.sizes.length ) {
				this.starterSizes();
			}

			const sizes = view.rows.sizes.map( ( row ) => view.slugOf( row ) );

			TextFields.STARTER_STYLES.forEach( ( [ slug, name, font, size, weight, lineHeight, letterSpacing, uppercase ] ) => {
				if ( ! view.rows.styles.some( ( row ) => view.slugOf( row ) === slug ) ) {
					view.rows.styles.push( {
						key: view.newKey(),
						list: 'styles',
						slug,
						saved: false,
						fixed: true,
						name,
						font: pickFont( font ),
						size: sizes.includes( size ) ? size : '',
						weight,
						lineHeight,
						letterSpacing,
						uppercase,
					} );
				}
			} );
		}

		// ---- Sizes typed straight into the SCSS ----

		// The step whose desktop size is closest.
		nearest( px ) {
			let best = null;

			this.view.rows.sizes.forEach( ( row ) => {
				if ( row.saved && ( ! best || Math.abs( row.max - px ) < Math.abs( best.max - px ) ) ) {
					best = row;
				}
			} );

			return best;
		}

		typedList() {
			const view = this.view;
			const typed = view.typed || [];
			const box = el( 'section', 'ds-tokens__typed' );
			const head = el( 'div', 'ds-tokens__listhead' );

			head.append( el( 'span', '', 'Typed into your styles' ), el( 'span', 'ds-media__count' + ( typed.length ? ' is-warn' : '' ), String( typed.length ) ) );
			box.append( head );

			if ( ! typed.length ) {
				box.append( el( 'p', 'ds-props__help', 'Every font-size in your styles uses a size step.' ) );
				return box;
			}

			box.append(
				el(
					'p',
					'ds-props__help',
					view.rows.sizes.some( ( row ) => row.saved )
						? 'font-size values written by hand. "Use" swaps one for a size step in every file (saved at once), so the whole site follows the scale.'
						: 'font-size values written by hand. Save some sizes first; then each can be swapped for a step.'
				)
			);

			typed.forEach( ( item ) => {
				const row = el( 'div', 'ds-tokens__typedrow' );
				const value = el( 'code', 'ds-tokens__typedvalue', item.value );
				const count = el( 'span', 'ds-tokens__typedcount', '×' + item.count );

				value.title = item.files.join( ', ' );
				count.title = item.files.join( ', ' );
				row.append( value, count );

				const step = item.px ? this.nearest( item.px ) : null;

				if ( ! item.px ) {
					row.append( el( 'span', 'ds-tokens__typedhint', 'relative, left alone' ) );
				} else if ( step ) {
					const use = el( 'button', 'ds-btn ds-tokens__use', 'Use ' + ( step.name || step.slug ) );

					use.type = 'button';
					use.title = 'Write $text-' + step.slug + ' (' + TextFields.sizeLabel( step ) + ') instead of ' + item.value + ', in ' + item.files.join( ', ' );
					use.disabled = view.dirty;

					if ( view.dirty ) {
						use.title = 'Save the design first.';
					}

					use.addEventListener( 'click', () => view.replaceSize( item, step ) );
					row.append( el( 'span', 'ds-tokens__typedhint', TextFields.px( item.px ) ), use );
				} else {
					row.append( el( 'span', 'ds-tokens__typedhint', TextFields.px( item.px ) ) );
				}

				box.append( row );
			} );

			return box;
		}
	}

	ds.TextFields = TextFields;
} )( window.DeskStudio );
