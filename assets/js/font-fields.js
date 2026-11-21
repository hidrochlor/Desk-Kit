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

	// The Design view's font fields: pick a family from the catalogue (open-source Google Fonts,
	// through Fontsource), tick its weights, set what the browser falls back to.
	//
	// Ticking a weight downloads that .woff2 file into the theme at once (so the preview shows
	// it); Save writes the font's files into theme.json and deletes files no font uses.
	// A font without a family is a plain font list of fonts already on the visitor's device.
	class FontFields {
		static WEIGHTS = {
			100: 'Thin',
			200: 'Extra light',
			300: 'Light',
			400: 'Regular',
			500: 'Medium',
			600: 'Semi bold',
			700: 'Bold',
			800: 'Extra bold',
			900: 'Black',
		};

		static FALLBACKS = {
			'sans-serif': 'system-ui, sans-serif',
			serif: 'Georgia, serif',
			monospace: 'ui-monospace, Consolas, monospace',
			handwriting: 'cursive',
			display: 'system-ui, sans-serif',
		};

		static catalogue = null; // Promise of [ [id, family, category, weights[], hasItalic] ]

		static loadCatalogue() {
			if ( ! FontFields.catalogue ) {
				FontFields.catalogue = ds.Api.fontCatalogue().catch( ( error ) => {
					FontFields.catalogue = null; // try again next time
					throw error;
				} );
			}

			return FontFields.catalogue;
		}

		// The CSS font list a font writes: its family first, then the fallbacks.
		static stackOf( row ) {
			return row.family ? "'" + row.family + "', " + ( row.fallback || 'sans-serif' ) : row.fontFamily || '';
		}

		// A saved font's list split back into family and fallbacks.
		static fallbackOf( row ) {
			if ( ! row.family ) {
				return '';
			}

			const rest = String( row.fontFamily || '' ).replace( /^\s*(['"]?)([^,'"]+)\1\s*,?\s*/, ( all, quote, name ) => ( name.trim() === row.family ? '' : all ) );
			return rest || 'sans-serif';
		}

		// @font-face rules for every font's files, so fonts show before they are saved.
		static faceCss( rows, themeUrl ) {
			return rows
				.filter( ( row ) => row.family )
				.flatMap( ( row ) =>
					row.faces.map(
						( face ) =>
							"@font-face{font-family:'" + row.family + "';font-weight:" + face.weight + ';font-style:' + face.style + ';font-display:swap;src:url(' + themeUrl + face.file + ") format('woff2')}"
					)
				)
				.join( '\n' );
		}

		static size( bytes ) {
			return bytes < 1024 ? bytes + ' B' : ( bytes / 1024 ).toFixed( bytes < 10240 ? 1 : 0 ) + ' KB';
		}

		// view: the DesignView (its fieldRow / textField helpers; textField reports its own edits).
		// onChange(): a family or weight changed (list, preview).
		constructor( view, onChange ) {
			this.view = view;
			this.onChange = onChange;
		}

		// The fields for one font, in the Selected panel's style.
		build( row ) {
			const box = el( 'div', 'ds-fontfields' );

			this.row = row;
			this.box = box;
			this.paint();
			return box;
		}

		paint() {
			const row = this.row;
			const nodes = [ this.familyRow() ];

			if ( row.family ) {
				nodes.push( this.weightsRow(), this.fallbackRow(), this.samples() );
			} else {
				nodes.push( this.stackRow() );
			}

			this.box.replaceChildren( ...nodes );
		}

		entry() {
			return this.entries ? this.entries.find( ( item ) => item[ 0 ] === this.row.id ) || null : null;
		}

		// Family: a search box over the catalogue; the current family shows in it.
		familyRow() {
			const row = this.row;
			const wrap = el( 'div', 'ds-fontfields__family' );
			const search = el( 'input' );
			const results = el( 'div', 'ds-fontfields__results' );
			const current = el( 'div', 'ds-fontfields__current' );

			search.type = 'text';
			search.spellcheck = false;
			search.placeholder = row.family ? 'Change: search the catalogue' : 'Search fonts, e.g. Inter, Lora';

			if ( row.family ) {
				const clear = el( 'button', 'ds-linkbtn', 'Use device fonts' );

				clear.type = 'button';
				clear.title = 'Stop using a font file: a plain list of fonts already on the visitor\'s device.';
				clear.addEventListener( 'click', () => {
					row.fontFamily = FontFields.stackOf( row );
					row.family = '';
					row.id = '';
					row.faces = [];
					this.changed();
				} );
				current.append( el( 'strong', '', row.family ), clear );
			} else {
				current.append( el( 'span', 'ds-fontfields__none', 'Device fonts (no file)' ) );
			}

			const show = async () => {
				const query = search.value.trim().toLowerCase();

				if ( ! query ) {
					results.replaceChildren();
					return;
				}

				results.replaceChildren( el( 'p', 'ds-fontfields__hint', 'Loading the catalogue…' ) );

				try {
					this.entries = await FontFields.loadCatalogue();
				} catch ( error ) {
					results.replaceChildren( el( 'p', 'ds-fontfields__hint is-error', error.message || 'Could not load the catalogue.' ) );
					return;
				}

				if ( search.value.trim().toLowerCase() !== query ) {
					return; // typed on; the newer call draws
				}

				const starts = [];
				const contains = [];

				this.entries.forEach( ( item ) => {
					const name = item[ 1 ].toLowerCase();

					if ( name.startsWith( query ) ) {
						starts.push( item );
					} else if ( name.includes( query ) ) {
						contains.push( item );
					}
				} );

				const found = starts.concat( contains ).slice( 0, 8 );

				results.replaceChildren(
					...( found.length
						? found.map( ( item ) => {
								const pick = el( 'button', 'ds-fontfields__result' );

								pick.type = 'button';
								pick.append( el( 'span', '', item[ 1 ] ), el( 'span', 'ds-fontfields__meta', item[ 2 ] + ' · ' + item[ 3 ].length + ( item[ 3 ].length === 1 ? ' weight' : ' weights' ) + ( item[ 4 ] ? ' + italic' : '' ) ) );
								pick.addEventListener( 'click', () => this.choose( item ) );
								return pick;
						  } )
						: [ el( 'p', 'ds-fontfields__hint', 'No font called "' + search.value.trim() + '".' ) ] )
				);
			};

			search.addEventListener( 'input', show );
			search.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					results.querySelector( 'button' )?.click();
				} else if ( event.key === 'Escape' ) {
					event.stopPropagation();
					search.value = '';
					show();
				}
			} );

			wrap.append( current, search, results );
			return this.view.fieldRow( 'F', 'Family', wrap );
		}

		// A family from the catalogue: its regular weight downloads at once.
		async choose( item ) {
			const row = this.row;
			const [ id, family, category, weights ] = item;
			const regular = weights.includes( 400 ) ? 400 : weights.reduce( ( best, w ) => ( Math.abs( w - 400 ) < Math.abs( best - 400 ) ? w : best ), weights[ 0 ] );

			row.family = family;
			row.id = id;
			row.faces = [];
			row.fallback = FontFields.FALLBACKS[ category ] || 'sans-serif';
			this.changed();
			await this.toggle( regular, 'normal' );
		}

		// Weights: a chip per weight the family has; ticked = its file is in the theme.
		weightsRow() {
			const row = this.row;
			const entry = this.entry();
			const wrap = el( 'div', 'ds-fontfields__weights' );
			const weights = entry ? entry[ 3 ] : [ ...new Set( row.faces.map( ( face ) => Number( face.weight ) ) ) ].sort();
			const styles = entry && entry[ 4 ] ? [ 'normal', 'italic' ] : [ ...new Set( [ 'normal', ...row.faces.map( ( face ) => face.style ) ] ) ];

			if ( ! entry ) {
				// The catalogue lists every weight; load it, then draw again.
				FontFields.loadCatalogue()
					.then( ( entries ) => {
						this.entries = entries;

						if ( this.row === row && this.entry() ) {
							this.paint();
						}
					} )
					.catch( () => {} );
			}

			styles.forEach( ( style ) => {
				const line = el( 'div', 'ds-fontfields__chips' );

				line.append( el( 'span', 'ds-fontfields__style', style === 'italic' ? 'Italic' : 'Upright' ) );
				weights.forEach( ( weight ) => {
					const face = row.faces.find( ( f ) => Number( f.weight ) === weight && f.style === style );
					const chip = el( 'button', 'ds-fontfields__chip' + ( face ? ' is-on' : '' ), String( weight ) );
					const busy = this.busy === weight + style;

					chip.type = 'button';
					chip.disabled = busy;
					chip.classList.toggle( 'is-busy', busy );
					chip.title = FontFields.WEIGHTS[ weight ] + ( style === 'italic' ? ' italic' : '' ) + ( face ? ' · ' + FontFields.size( face.size ) + ' · click to drop' : ' · click to add' );
					chip.style.fontWeight = weight;
					chip.style.fontStyle = style;
					chip.addEventListener( 'click', () => this.toggle( weight, style ) );
					line.append( chip );
				} );
				wrap.append( line );
			} );

			const total = row.faces.reduce( ( sum, face ) => sum + ( face.size || 0 ), 0 );
			const note = row.faces.length
				? row.faces.length + ( row.faces.length === 1 ? ' file · ' : ' files · ' ) + FontFields.size( total ) + '. A page downloads only the weights it uses.'
				: 'No weight ticked: the site shows the fallback fonts.';

			wrap.append( el( 'p', 'ds-props__help', note ) );
			this.errorEl = el( 'p', 'ds-fontfields__hint is-error' );
			wrap.append( this.errorEl );

			return this.view.fieldRow( 'W', 'Weights', wrap );
		}

		async toggle( weight, style ) {
			const row = this.row;
			const at = row.faces.findIndex( ( face ) => Number( face.weight ) === weight && face.style === style );

			if ( at >= 0 ) {
				row.faces.splice( at, 1 );
				this.changed();
				return;
			}

			this.busy = weight + style;
			this.paint();

			try {
				const file = await ds.Api.fontFile( row.id, weight, style );

				row.faces.push( { weight: String( weight ), style, file: file.file, size: file.size } );
				row.faces.sort( ( a, b ) => a.weight - b.weight || a.style.localeCompare( b.style ) );
				this.busy = null;
				this.changed();
			} catch ( error ) {
				this.busy = null;
				this.paint();

				if ( this.errorEl ) {
					this.errorEl.textContent = error.message || 'Could not download it.';
				}
			}
		}

		fallbackRow() {
			const row = this.row;
			const field = this.view.textField( row.fallback, 'system-ui, sans-serif', ( value ) => {
				row.fallback = value;
			} );

			return this.view.fieldRow( '↳', 'Fallback', field, 'Shown while the file loads, or if it fails. End with serif, sans-serif or monospace.' );
		}

		// A font without a file: the font list as typed.
		stackRow() {
			const row = this.row;
			const field = this.view.textField( row.fontFamily, "Georgia, 'Times New Roman', serif", ( value ) => {
				row.fontFamily = value;
			} );

			return this.view.fieldRow( 'L', 'Font list', field, 'Fonts already on the visitor\'s device, tried left to right. Search above to host a real font instead.' );
		}

		// One line per ticked weight, in that weight.
		samples() {
			const row = this.row;
			const box = el( 'div', 'ds-fontfields__samples' );

			row.faces.forEach( ( face ) => {
				const line = el( 'div', 'ds-fontfields__sample' );
				const text = el( 'span', 'ds-fontfields__sampletext', 'The quick brown fox jumps over the lazy dog' );

				text.style.fontFamily = FontFields.stackOf( row );
				text.style.fontWeight = face.weight;
				text.style.fontStyle = face.style;
				line.append( el( 'span', 'ds-fontfields__samplew', face.weight + ( face.style === 'italic' ? 'i' : '' ) ), text );
				box.append( line );
			} );

			return box;
		}

		changed() {
			this.paint();
			this.onChange();
		}
	}

	ds.FontFields = FontFields;
} )( window.DeskStudio );
