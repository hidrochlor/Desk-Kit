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

	// The Design view's text styles, and the sizes typed straight into the SCSS (Output menu:
	// each can be swapped for a step).
	//
	// The sizes themselves (xs..2xl) come from the text scale (DesignScale): base size and ratio.
	// A style mixes font, size step, weight, line height, letter spacing and capitals; styles
	// called h1-h6 and body are also the site's defaults for those elements.
	class TextFields {
		static ELEMENTS = [ 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body' ];

		// The standard styles (the server has the same list): [slug, name, font role, size, weight,
		// line height, letter spacing].
		static STANDARD = [
			[ 'h1', 'Heading 1', 'heading', '2xl', '700', 'heading', '-0.02' ],
			[ 'h2', 'Heading 2', 'heading', 'xl', '700', 'heading', '-0.01' ],
			[ 'body', 'Body', 'body', 'm', '400', 'body', '' ],
		];

		static LINE_HEIGHTS = [ '1', '1.1', '1.15', '1.2', '1.25', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '2' ];

		static sizeLabel( size ) {
			return ds.DesignScale.range( size.min, size.max );
		}

		// A style's line height as a number: "body"/"heading" are the scale's line heights.
		static lineHeightOf( style, view ) {
			const leading = view.scale.text.leading;
			return style.lineHeight === 'body' ? leading[ 0 ] : style.lineHeight === 'heading' ? leading[ 1 ] : style.lineHeight;
		}

		// The CSS of a style, written out (the board and the list draw their samples with it).
		static styleCss( style, view ) {
			const css = {};
			const font = view.rows.fonts.find( ( row ) => view.slugOf( row ) === style.font );
			const size = view.rows.sizes.find( ( row ) => row.slug === style.size );
			const line = TextFields.lineHeightOf( style, view );

			if ( font ) {
				css.fontFamily = ds.FontFields.stackOf( font );
			}

			if ( size ) {
				css.fontSize = ds.DesignScale.fluid( size.min, size.max );
			}

			if ( style.weight ) {
				css.fontWeight = style.weight;
			}

			if ( line ) {
				css.lineHeight = String( line );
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
							view.renderSide();
						}
					},
				} );

				return view.fieldRow( mark, label, dd.el, help );
			};
			const unset = { value: '', label: 'Not set (inherits)' };
			const fonts = [ unset ].concat( view.rows.fonts.map( ( font ) => ( { value: view.slugOf( font ), label: font.name || view.slugOf( font ) } ) ) );
			const sizes = [ unset ].concat( view.rows.sizes.map( ( size ) => ( { value: size.slug, label: size.name + ' · ' + TextFields.sizeLabel( size ) } ) ) );
			const font = view.rows.fonts.find( ( f ) => view.slugOf( f ) === row.font );
			const hosted = font && font.family ? [ ...new Set( font.faces.map( ( face ) => face.weight ) ) ] : null;
			const weights = [ unset ].concat(
				[ 100, 200, 300, 400, 500, 600, 700, 800, 900 ].map( ( w ) => ( {
					value: String( w ),
					label: w + ' · ' + ds.FontFields.WEIGHTS[ w ] + ( hosted && ! hosted.includes( String( w ) ) ? ' (no file: the browser fakes it)' : '' ),
				} ) )
			);
			const leading = view.scale.text.leading;
			const lines = [ unset, { value: 'body', label: 'Body text · ' + leading[ 0 ] }, { value: 'heading', label: 'Headings · ' + leading[ 1 ] } ].concat( TextFields.LINE_HEIGHTS.map( ( v ) => ( { value: v, label: v } ) ) );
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
				dropdown( 'lineHeight', lines, '↕', 'Line height', 'Body text and Headings follow the line heights set in the middle.' ),
				text( 'letterSpacing', '0', '↔', 'Letter spacing (em)', 'e.g. -0.02 for big headings, 0.1 for small capitals.' ),
				view.fieldRow( 'A', 'Capitals', caps ),
				el( 'p', 'ds-props__help ds-tokens__stylenote', element ? 'Also the site\'s default for every <' + slug + '>. A part\'s own SCSS still wins.' : 'Use it in a part\'s SCSS: @include text-' + ( slug || 'name' ) + ';' )
			);

			return box;
		}

		// h1, h2 and body (those not there yet), with this site's fonts.
		standardStyles() {
			const view = this.view;
			const fonts = view.rows.fonts.map( ( row ) => view.slugOf( row ) );
			const pickFont = ( role ) => ( fonts.includes( role ) ? role : fonts[ 0 ] || '' );

			TextFields.STANDARD.forEach( ( [ slug, name, font, size, weight, lineHeight, letterSpacing ] ) => {
				if ( ! view.rows.styles.some( ( row ) => view.slugOf( row ) === slug ) ) {
					view.rows.styles.push( { key: view.newKey(), list: 'styles', slug, saved: false, fixed: true, name, font: pickFont( font ), size, weight, lineHeight, letterSpacing, uppercase: false } );
				}
			} );
		}

		// ---- Sizes typed straight into the SCSS ----

		// The step whose desktop size is closest.
		nearest( px ) {
			let best = null;

			this.view.rows.sizes.forEach( ( row ) => {
				if ( ! best || Math.abs( row.max - px ) < Math.abs( best.max - px ) ) {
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

			head.append( el( 'span', '', 'Font sizes typed by hand' ), el( 'span', 'ds-media__count' + ( typed.length ? ' is-warn' : '' ), String( typed.length ) ) );
			box.append( head );

			if ( ! typed.length ) {
				box.append( el( 'p', 'ds-props__help', 'Every font-size in your styles uses a size step.' ) );
				return box;
			}

			box.append(
				el(
					'p',
					'ds-props__help',
					view.saved
						? 'font-size values written by hand in the parts\' SCSS. "Use" swaps one for the nearest step in every file (saved at once), so the whole site follows the scale.'
						: 'font-size values written by hand. Save the design first; then each can be swapped for a step.'
				)
			);

			typed.forEach( ( item ) => {
				const row = el( 'div', 'ds-tokens__typedrow' );
				const value = el( 'code', 'ds-tokens__typedvalue', item.value );
				const count = el( 'span', 'ds-tokens__typedcount', '×' + item.count );

				value.title = item.files.join( ', ' );
				count.title = item.files.join( ', ' );
				row.append( value, count );

				const step = item.px && view.saved ? this.nearest( item.px ) : null;

				if ( ! item.px ) {
					row.append( el( 'span', 'ds-tokens__typedhint', 'relative, left alone' ) );
				} else if ( step ) {
					const use = el( 'button', 'ds-btn ds-tokens__use', 'Use ' + step.name );

					use.type = 'button';
					use.title = 'Write $text-' + step.slug + ' (' + TextFields.sizeLabel( step ) + ') instead of ' + item.value + ', in ' + item.files.join( ', ' );
					use.disabled = view.dirty;

					if ( view.dirty ) {
						use.title = 'Save the design first.';
					}

					use.addEventListener( 'click', () => view.replaceSize( item, step ) );
					row.append( el( 'span', 'ds-tokens__typedhint', ds.DesignScale.num( item.px, 1 ) + ' px' ), use );
				} else {
					row.append( el( 'span', 'ds-tokens__typedhint', ds.DesignScale.num( item.px, 1 ) + ' px' ) );
				}

				box.append( row );
			} );

			return box;
		}
	}

	ds.TextFields = TextFields;
} )( window.DeskStudio );
