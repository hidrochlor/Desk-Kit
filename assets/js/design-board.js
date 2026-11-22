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

	// The Design view's middle: the design system drawn from its tokens, not the site.
	// Each menu has its knobs (the few numbers the tokens are made from) and the tokens at real
	// size: color shades and contrast, font weights, the text ladder and styles at a screen width
	// you pick, spacing bars, page widths and corners, shadows, border, overlay, speed; Output
	// shows the generated SCSS. Clicking a token opens it in the list on the right.
	//
	// render() builds the menu; refresh() redraws only the "live" parts (never the knobs, so a
	// number being typed keeps its focus) and brings the knobs' values up to date.
	class DesignBoard {
		static WIDTHS = [
			[ 390, 'Phone' ],
			[ 768, 'Tablet' ],
			[ 1024, 'Laptop' ],
			[ 1280, 'Desktop' ],
		];

		static PHONE_DESKTOP = [
			[ '▯', 'Phone' ],
			[ '▭', 'Desktop' ],
		];

		static SAMPLE = 'The quick brown fox jumps over the lazy dog';
		static PARAGRAPH = 'Good design is as little design as possible. Less, but better, because it concentrates on the essential aspects, and the products are not burdened with non-essentials.';

		constructor( root, view ) {
			this.root = root;
			this.view = view;
			this.width = 1280;
			this.live = [];
			this.syncs = [];
			this.drawn = null;

			try {
				this.width = Number( window.localStorage.getItem( 'deskStudioBoardWidth' ) ) || 1280;
			} catch ( error ) {
				// Private window: start at desktop.
			}
		}

		render() {
			const menu = this.view.menu;
			const scroll = this.drawn === menu ? this.root.scrollTop : 0;
			const page = el( 'div', 'ds-board__page' );

			this.live = [];
			this.syncs = [];
			page.append( ...this[ menu ]() );
			this.root.replaceChildren( page );
			this.root.scrollTop = scroll;
			this.drawn = menu;
		}

		// Redraws what the tokens show; knobs being typed in keep their text.
		refresh() {
			if ( this.drawn !== this.view.menu ) {
				this.render();
				return;
			}

			this.live.forEach( ( { node, draw } ) => node.replaceChildren( ...draw() ) );
			this.syncs.forEach( ( sync ) => sync() );
		}

		// A part of the board redrawn on every change.
		liveEl( className, draw ) {
			const node = el( 'div', className );

			node.replaceChildren( ...draw() );
			this.live.push( { node, draw } );
			return node;
		}

		// A clickable token on the board: opens it on the right.
		item( row, className, tag = 'button' ) {
			const node = el( tag, className + ( row.key === this.view.selected ? ' is-active' : '' ) );

			if ( tag === 'button' ) {
				node.type = 'button';
			}

			node.addEventListener( 'click', ( event ) => {
				event.stopPropagation();
				this.view.select( row.key, true );
			} );
			return node;
		}

		section( title, note ) {
			const head = el( 'header', 'ds-board__head' );

			head.append( el( 'h3', 'ds-board__title', title ) );

			if ( note ) {
				head.append( el( 'p', 'ds-board__note', note ) );
			}

			return head;
		}

		// ---- Knobs: the numbers the tokens are made from ----

		get( path ) {
			return path.split( '.' ).reduce( ( obj, key ) => obj[ key ], this.view.scale );
		}

		// A number (or a phone/desktop pair) of the scale, typed in place. Out of range = marked,
		// not used.
		knob( label, path, { pair = false, index = null, unit = '', min = 0, max = 100, marks = DesignBoard.PHONE_DESKTOP, help = '' } = {} ) {
			const box = el( 'div', 'ds-knob' );
			const fields = el( 'div', 'ds-knob__fields' );
			const slots = pair ? [ 0, 1 ] : [ index ];

			box.append( el( 'span', 'ds-knob__label', label ) );

			slots.forEach( ( slot, i ) => {
				const field = el( 'label', 'ds-knob__field' );
				const input = el( 'input' );
				const read = () => {
					const value = this.get( path );
					return slot === null ? value : value[ slot ];
				};

				input.type = 'text';
				input.inputMode = 'decimal';
				input.spellcheck = false;
				input.value = String( read() );
				input.title = ( pair ? marks[ i ][ 1 ] + ': ' : '' ) + min + ' to ' + max + ( unit ? ' ' + unit : '' );
				input.addEventListener( 'input', () => {
					const raw = input.value.trim().replace( ',', '.' );
					const value = Number( raw );
					const ok = raw !== '' && Number.isFinite( value ) && value >= min && value <= max;

					field.classList.toggle( 'is-bad', ! ok );

					if ( ! ok ) {
						return;
					}

					if ( slot === null ) {
						const keys = path.split( '.' );
						const last = keys.pop();

						keys.reduce( ( obj, key ) => obj[ key ], this.view.scale )[ last ] = value;
					} else {
						this.get( path )[ slot ] = value;
					}

					this.view.changed();
				} );
				input.addEventListener( 'blur', () => {
					input.value = String( read() );
					field.classList.remove( 'is-bad' );
				} );
				this.syncs.push( () => {
					if ( document.activeElement !== input ) {
						input.value = String( read() );
					}
				} );

				if ( pair ) {
					const mark = el( 'span', 'ds-knob__mark', marks[ i ][ 0 ] );

					mark.title = marks[ i ][ 1 ];
					field.append( mark );
				}

				field.append( input );

				if ( unit ) {
					field.append( el( 'span', 'ds-knob__unit', unit ) );
				}

				fields.append( field );
			} );

			box.append( fields );

			if ( help ) {
				box.append( el( 'p', 'ds-knob__help', help ) );
			}

			return box;
		}

		// A color of the palette for an effect (shadow, border, overlay).
		colorKnob( label, key, withShades, help = '' ) {
			const box = el( 'div', 'ds-knob' );
			const dd = new ds.Dropdown( {
				className: 'ds-knob__dd',
				options: this.view.colorOptions( withShades ),
				value: this.view.scale.effects[ key ],
				onChange: ( value ) => {
					this.view.scale.effects[ key ] = value;
					this.view.changed();
				},
			} );

			box.append( el( 'span', 'ds-knob__label', label ), dd.el );

			if ( help ) {
				box.append( el( 'p', 'ds-knob__help', help ) );
			}

			return box;
		}

		// Knobs side by side, with "Standard values" to go back.
		knobs( items, groups ) {
			const box = el( 'div', 'ds-knobs' );
			const reset = el( 'button', 'ds-linkbtn ds-knobs__reset', 'Standard values' );

			reset.type = 'button';
			reset.title = 'Put these numbers back to the standard ones (not saved until you Save).';
			reset.addEventListener( 'click', () => this.view.resetScale( groups ) );
			box.append( ...items, reset );
			return box;
		}

		// ---- Screen width (text and spacing grow with it) ----

		widthBar() {
			const bar = el( 'div', 'ds-board__widthbar' );
			const presets = el( 'div', 'ds-seg' );
			const slider = el( 'input', 'ds-board__slider' );

			this.readout = el( 'span', 'ds-board__readout', this.width + ' px wide' );
			this.presets = DesignBoard.WIDTHS.map( ( [ width, label ] ) => {
				const button = el( 'button', 'ds-board__preset' + ( this.width === width ? ' is-active' : '' ), label );

				button.type = 'button';
				button.title = width + ' px';
				button.addEventListener( 'click', () => {
					slider.value = width;
					this.setWidth( width );
				} );
				presets.append( button );
				return button;
			} );

			slider.type = 'range';
			slider.min = 320;
			slider.max = 1440;
			slider.step = 10;
			slider.value = this.width;
			slider.title = 'Screen width: drag to see the sizes grow and shrink';
			slider.addEventListener( 'input', () => this.setWidth( Number( slider.value ) ) );

			bar.append( presets, slider, this.readout );
			return bar;
		}

		setWidth( width ) {
			this.width = width;

			try {
				window.localStorage.setItem( 'deskStudioBoardWidth', String( width ) );
			} catch ( error ) {
				// Not kept: fine.
			}

			this.readout.textContent = width + ' px wide';
			this.presets.forEach( ( button, i ) => button.classList.toggle( 'is-active', DesignBoard.WIDTHS[ i ][ 0 ] === width ) );
			this.refresh();
		}

		at( row ) {
			return ds.DesignScale.at( row.min, row.max, this.width );
		}

		// ---- Colors ----

		colors() {
			const view = this.view;
			const cards = el( 'div', 'ds-ccards' );
			const add = el( 'button', 'ds-ccards__add', '+ Add color' );
			const S = ds.DesignScale;

			view.rows.colors.forEach( ( row ) => cards.append( this.colorCard( row ) ) );
			add.type = 'button';
			add.addEventListener( 'click', () => view.add( 'colors' ) );
			cards.append( add );

			return [
				this.section( 'Colors', 'Each color makes seven shades of the same hue, from ultra light to ultra dark. Click a shade to copy its name.' ),
				cards,
				this.section( 'Shade ladder', 'How light each shade is (0 = black, 100 = white), the same for every color.' ),
				this.knobs(
					S.SHADES.map( ( shade, i ) => this.knob( S.SHADE_SHORT[ i ], 'shades', { index: i, unit: '%', min: 0, max: 100, help: shade.replace( '-', ' ' ) } ) ),
					[ 'shades' ]
				),
				this.section( 'Contrast', 'Text color (rows) on background color (columns). AAA 7 and up, AA 4.5 and up: fine for body text. Large 3 and up: only big or bold text. A cross: hard to read.' ),
				this.liveEl( 'ds-board__gridwrap', () => [ this.contrastGrid() ] ),
			];
		}

		colorCard( row ) {
			const view = this.view;
			const card = el( 'div', 'ds-ccard' );
			const head = el( 'div', 'ds-ccard__head' );
			const base = el( 'label', 'ds-ccard__base' );
			const hex = el( 'input' );
			const pick = view.colorPicker( row, ( value ) => {
				hex.value = value;
				base.classList.remove( 'is-bad' );
			} );

			hex.type = 'text';
			hex.spellcheck = false;
			hex.value = row.color || '';
			hex.addEventListener( 'input', () => {
				const value = hex.value.trim();
				const ok = ds.DesignView.isHex( value );

				base.classList.toggle( 'is-bad', ! ok );

				if ( ok ) {
					row.color = value;
					pick.sync();
					view.changed();
				}
			} );
			hex.addEventListener( 'blur', () => {
				hex.value = row.color || '';
				base.classList.remove( 'is-bad' );
			} );
			base.append( el( 'span', 'ds-ccard__baselabel', 'Base' ), hex );

			this.syncs.push( () => {
				if ( document.activeElement !== hex ) {
					hex.value = row.color || '';
				}

				pick.sync();
				card.classList.toggle( 'is-active', row.key === view.selected );
			} );
			card.classList.toggle( 'is-active', row.key === view.selected );

			head.append(
				pick.mark,
				this.liveEl( 'ds-ccard__title', () => {
					const title = this.item( row, 'ds-ccard__name' );
					const used = view.usageOf( row );

					title.append( el( 'span', 'ds-board__name', row.name || 'New color' ), el( 'code', 'ds-board__code', view.codeOf( row ) || '—' ), el( 'span', 'ds-board__meta', used ? used.count + ( used.count === 1 ? ' use' : ' uses' ) : 'unused' ) );
					return [ title ];
				} ),
				base
			);

			card.append(
				head,
				this.liveEl( 'ds-ccard__ladder', () => {
					const shades = ds.DesignScale.shades( row.color, view.scale.shades );

					if ( ! shades ) {
						return [ el( 'p', 'ds-board__empty', 'Not a color yet: type #rgb or #rrggbb.' ) ];
					}

					const slug = view.slugOf( row ) || 'x';

					return shades.map( ( shade, i ) => {
						const cell = el( 'button', 'ds-ccard__shade' );
						const name = '$color-' + slug + '-' + ds.DesignScale.SHADES[ i ];
						const dark = ds.DesignScale.contrast( shade, '#ffffff' ) > ds.DesignScale.contrast( shade, '#000000' );

						cell.type = 'button';
						cell.style.background = shade;
						cell.style.color = dark ? '#fff' : '#111';
						cell.title = name + '  ' + shade + ' · click to copy the name';
						cell.append( el( 'span', 'ds-ccard__short', ds.DesignScale.SHADE_SHORT[ i ] ), el( 'span', 'ds-ccard__hex', shade ) );
						cell.addEventListener( 'click', () => ds.DesignView.copy( name ) );
						return cell;
					} );
				} )
			);

			return card;
		}

		contrastGrid() {
			const view = this.view;
			const colors = view.rows.colors.filter( ( row ) => ds.DesignView.isHex( row.color ) ).map( ( row ) => ( { name: row.name || 'New', color: row.color } ) );
			const grid = el( 'div', 'ds-board__grid' );

			if ( ! colors.some( ( c ) => /^#(fff|ffffff)$/i.test( c.color ) ) ) {
				colors.push( { name: 'White', color: '#ffffff' } );
			}

			grid.style.gridTemplateColumns = '110px repeat(' + colors.length + ', minmax( 86px, 1fr ))';
			grid.append( el( 'span', 'ds-board__corner', 'text ↓  on →' ) );
			colors.forEach( ( bg ) => grid.append( el( 'span', 'ds-board__colhead', bg.name ) ) );

			colors.forEach( ( fg ) => {
				grid.append( el( 'span', 'ds-board__rowhead', fg.name ) );

				colors.forEach( ( bg ) => {
					const cell = el( 'span', 'ds-board__cell' );

					if ( fg === bg ) {
						cell.classList.add( 'is-same' );
						grid.append( cell );
						return;
					}

					const ratio = ds.DesignScale.contrast( fg.color, bg.color );
					const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'Large' : '✕';

					cell.style.background = bg.color;
					cell.style.color = fg.color;
					cell.title = fg.name + ' on ' + bg.name + ': ' + ratio.toFixed( 2 ) + ' : 1';
					// Rounded down, so 4.47 never reads as 4.5.
					cell.append( el( 'span', 'ds-board__aa', 'Aa' ), el( 'span', 'ds-board__grade is-' + grade.toLowerCase().replace( '✕', 'fail' ), grade + ' ' + ( Math.floor( ratio * 10 ) / 10 ).toFixed( 1 ) ) );
					grid.append( cell );
				} );
			} );

			return grid;
		}

		// ---- Fonts ----

		fonts() {
			const list = this.liveEl( 'ds-board__fonts', () =>
				this.view.rows.fonts.map( ( row ) => {
					const card = this.item( row, 'ds-board__font' );
					const stack = ds.FontFields.stackOf( row );
					const top = el( 'span', 'ds-board__fonttop' );
					const big = el( 'span', 'ds-board__big', 'Aa Bb Cc 123' );
					const weights = el( 'span', 'ds-board__weights' );
					const faces = row.family && row.faces.length ? row.faces : [ { weight: '400', style: 'normal' }, { weight: '700', style: 'normal' } ];
					const total = row.family ? row.faces.reduce( ( sum, face ) => sum + ( face.size || 0 ), 0 ) : 0;

					big.style.fontFamily = stack;
					top.append(
						el( 'span', 'ds-board__name', row.name || 'New font' ),
						el( 'code', 'ds-board__code', this.view.codeOf( row ) || '—' ),
						el( 'span', 'ds-board__meta', row.family ? row.family + ' · ' + row.faces.length + ( row.faces.length === 1 ? ' file · ' : ' files · ' ) + ds.FontFields.size( total ) + ' · hosted with the theme' : 'Device fonts: ' + stack )
					);

					faces.forEach( ( face ) => {
						const line = el( 'span', 'ds-board__weight' );
						const sample = el( 'span', 'ds-board__weighttext', DesignBoard.SAMPLE );

						sample.style.fontFamily = stack;
						sample.style.fontWeight = face.weight;
						sample.style.fontStyle = face.style;
						line.append( el( 'span', 'ds-board__weightlabel', face.weight + ( face.style === 'italic' ? ' italic' : '' ) + ' · ' + ds.FontFields.WEIGHTS[ face.weight ] ), sample );
						weights.append( line );
					} );

					card.append( top, big, weights );
					return card;
				} )
			);

			return [ this.section( 'Fonts', 'Each font with the weights it has files for. A device font shows Regular and Bold as the visitor\'s computer draws them.' ), list ];
		}

		// ---- Text ----

		text() {
			const view = this.view;
			const S = ds.DesignScale;

			return [
				this.section( 'Text', 'Six sizes, XS to 2XL, made from a base size and a ratio. M is body text; each step up multiplies by the ratio. Change a site\'s whole type by changing these numbers.' ),
				this.knobs(
					[
						this.knob( 'Base size', 'text.base', { pair: true, unit: 'px', min: 8, max: 40, help: 'Step M: body text.' } ),
						this.knob( 'Ratio', 'text.ratio', { pair: true, min: 1, max: 2, help: '1.2 calm · 1.25 · 1.333 bold. Phone usually smaller.' } ),
						this.knob( 'Line height', 'text.leading', {
							pair: true,
							min: 0.8,
							max: 3,
							marks: [
								[ 'B', 'Body text' ],
								[ 'H', 'Headings' ],
							],
							help: 'Body text, headings ($leading-body, $leading-heading).',
						} ),
					],
					[ 'text' ]
				),
				this.widthBar(),
				this.liveEl( 'ds-board__textbody', () => {
					const bodyFont = view.rows.fonts.find( ( row ) => view.slugOf( row ) === 'body' ) || view.rows.fonts[ 0 ];
					const ladder = el( 'div', 'ds-board__ladder' );
					const styles = el( 'div', 'ds-board__styles' );

					view.rows.sizes.forEach( ( row ) => {
						const step = this.item( row, 'ds-board__step' );
						const px = this.at( row );
						const meta = el( 'span', 'ds-board__stepmeta' );
						const sample = el( 'span', 'ds-board__stepsample', DesignBoard.SAMPLE );

						meta.append( el( 'span', 'ds-board__name', row.name ), el( 'code', 'ds-board__code', view.codeOf( row ) ), el( 'span', 'ds-board__px', px + ' px' ), el( 'span', 'ds-board__meta', S.range( row.min, row.max ) ) );
						sample.style.fontSize = px + 'px';
						sample.style.fontFamily = bodyFont ? ds.FontFields.stackOf( bodyFont ) : '';
						step.append( meta, sample );
						ladder.append( step );
					} );

					view.rows.styles.forEach( ( row ) => {
						const card = this.item( row, 'ds-board__style' );
						const css = ds.TextFields.styleCss( row, view );
						const size = view.rows.sizes.find( ( s ) => s.slug === row.size );
						const long = [ 'body', 'lead', 'small' ].includes( view.slugOf( row ) );
						const sample = el( 'span', 'ds-board__stylesample', long ? DesignBoard.PARAGRAPH : row.uppercase ? 'Section label' : DesignBoard.SAMPLE );
						const line = ds.TextFields.lineHeightOf( row, view );
						const spec = [
							row.name || 'New style',
							row.font ? view.fontName( row.font ) : '',
							size ? size.name + ' ' + this.at( size ) + 'px' : '',
							row.weight,
							line ? 'line ' + line : '',
							row.letterSpacing ? row.letterSpacing + 'em' : '',
							row.uppercase ? 'caps' : '',
						].filter( Boolean );

						Object.assign( sample.style, css );

						if ( size ) {
							sample.style.fontSize = this.at( size ) + 'px';
						}

						card.append( el( 'span', 'ds-board__spec', spec.join( ' · ' ) ), sample, el( 'code', 'ds-board__code', view.codeOf( row ) || '' ) );
						styles.append( card );
					} );

					if ( ! view.rows.styles.length ) {
						styles.append( el( 'p', 'ds-board__empty', 'No text styles yet: add h1, h2 and body on the right.' ) );
					}

					return [ this.section( 'Sizes' ), ladder, this.section( 'Styles', 'h1, h2 and body are the site\'s defaults for those tags. Add more on the right (a lead paragraph, a label…).' ), styles ];
				} ),
			];
		}

		// ---- Spacing ----

		spacing() {
			const view = this.view;
			const bars = ( rows ) =>
				rows.map( ( row ) => {
					const line = this.item( row, 'ds-sbar' );
					const px = this.at( row );
					const bar = el( 'span', 'ds-sbar__bar' + ( row.section ? ' is-section' : '' ) );

					bar.style.width = px + 'px';
					line.append( el( 'span', 'ds-board__name ds-sbar__name', row.name ), bar, el( 'span', 'ds-board__px', px + ' px' ), el( 'code', 'ds-board__code', view.codeOf( row ) ), el( 'span', 'ds-board__meta', ds.DesignScale.range( row.min, row.max ) ) );
					return line;
				} );

			return [
				this.section( 'Spacing', 'Every gap, padding and margin as six steps. Bars are real size at the screen width below.' ),
				this.knobs(
					[
						this.knob( 'Base size', 'space.base', { pair: true, unit: 'px', min: 2, max: 64, help: 'Step M: the usual gap.' } ),
						this.knob( 'Ratio', 'space.ratio', { pair: true, min: 1, max: 2.5, help: 'Each step up multiplies by it.' } ),
						this.knob( 'Section ×', 'space.section', { pair: true, min: 1, max: 10, help: 'Section space = M, L, XL times this.' } ),
					],
					[ 'space' ]
				),
				this.widthBar(),
				this.liveEl( 'ds-sbars', () => [
					this.section( 'Steps' ),
					...bars( view.rows.space.filter( ( row ) => ! row.section ) ),
					this.section( 'Section spacing', 'Space above and below a section: $section-space-m between ordinary sections, l and xl for a bigger break.' ),
					...bars( view.rows.space.filter( ( row ) => row.section ) ),
				] ),
			];
		}

		// ---- Layout and corners ----

		layout() {
			const view = this.view;
			const S = ds.DesignScale;
			const sc = view.scale;
			const rows = ( token ) => view.rows.layout.find( ( row ) => row.token === token );

			return [
				this.section( 'Layout', 'How wide the content may get, and the space at the edges of the screen.' ),
				this.liveEl( 'ds-wd', () => {
					const wide = this.item( rows( 'wide-width' ), 'ds-wd__wide', 'div' );
					const content = this.item( rows( 'content-width' ), 'ds-wd__content', 'div' );
					const gutter = rows( 'gutter' );
					const share = ( gutter.max / sc.layout.wide ) * 100;
					const left = this.item( gutter, 'ds-wd__gutter is-left', 'div' );
					const right = this.item( gutter, 'ds-wd__gutter is-right', 'div' );

					content.style.width = Math.min( 100, ( sc.layout.content / sc.layout.wide ) * 100 ) + '%';
					left.style.width = Math.max( 1, share ) + '%';
					right.style.width = Math.max( 1, share ) + '%';
					wide.append( el( 'span', 'ds-wd__label', 'wide ' + S.num( sc.layout.wide ) + ' px' ) );
					content.append( el( 'span', 'ds-wd__label', 'content ' + S.num( sc.layout.content ) + ' px' ) );
					left.title = 'Side padding ' + S.range( gutter.min, gutter.max );
					right.title = left.title;
					wide.append( left, content, right );
					return [ wide, el( 'p', 'ds-board__note', 'Purple edges: side padding, ' + S.range( gutter.min, gutter.max ) + '.' ) ];
				} ),
				this.knobs(
					[
						this.knob( 'Content width', 'layout.content', { unit: 'px', min: 320, max: 3000, help: 'Text and cards.' } ),
						this.knob( 'Wide width', 'layout.wide', { unit: 'px', min: 320, max: 4000, help: 'Big images, galleries.' } ),
						this.knob( 'Side padding', 'layout.gutter', { pair: true, unit: 'px', min: 0, max: 200, help: 'At the screen edges.' } ),
					],
					[ 'layout' ]
				),
				this.section( 'Corners', 'Five corner sizes from a base and a ratio, plus full for pills and circles.' ),
				this.knobs(
					[ this.knob( 'Base', 'radius.base', { unit: 'px', min: 0, max: 64, help: 'Corner M.' } ), this.knob( 'Ratio', 'radius.ratio', { min: 1, max: 3, help: 'Each step up multiplies by it.' } ) ],
					[ 'radius' ]
				),
				this.liveEl( 'ds-radii', () =>
					view.rows.layout
						.filter( ( row ) => row.look === 'radius' )
						.map( ( row ) => {
							const card = this.item( row, 'ds-radii__item' );
							const shape = el( 'span', 'ds-radii__shape' );

							shape.style.borderRadius = row.css;
							card.append( shape, el( 'span', 'ds-board__name', row.name.replace( 'Corner ', '' ) ), el( 'span', 'ds-board__meta', row.token === 'radius-full' ? 'full' : S.num( row.px, 1 ) + ' px' ) );
							return card;
						} )
				),
			];
		}

		// ---- Effects ----

		effects() {
			const view = this.view;
			const fx = ( token ) => view.rows.effects.find( ( row ) => row.token === token );
			const surface = () => {
				// The lightest color of the palette: the page the effects sit on.
				const light = view.rows.colors.filter( ( row ) => ds.DesignView.isHex( row.color ) ).sort( ( a, b ) => ds.DesignScale.contrast( b.color, '#000000' ) - ds.DesignScale.contrast( a.color, '#000000' ) )[ 0 ];
				return light ? light.color : '#ffffff';
			};

			return [
				this.section( 'Shadows', 'Three depths, S M L, in one color.' ),
				this.knobs( [ this.knob( 'Strength', 'effects.shadow', { unit: '%', min: 0, max: 100, help: 'How dark: S, then M and L a little more.' } ), this.colorKnob( 'Shadow color', 'shadowColor', false ) ], [ 'effects' ] ),
				this.liveEl( 'ds-fx ds-fx--shadows', () => {
					const out = [ 's', 'm', 'l' ].map( ( slug ) => {
						const row = fx( 'shadow-' + slug );
						const card = this.item( row, 'ds-fx__card', 'div' );

						card.style.boxShadow = row.css;
						card.append( el( 'span', '', row.name ), el( 'code', 'ds-fx__code', view.codeOf( row ) ) );
						return card;
					} );

					this.paintSurface( out, surface() );
					return out;
				} ),
				this.section( 'Border', 'One border for cards, inputs and lines.' ),
				this.knobs( [ this.knob( 'Width', 'effects.border', { unit: 'px', min: 0, max: 10 } ), this.colorKnob( 'Border color', 'borderColor', true ) ], [ 'effects' ] ),
				this.liveEl( 'ds-fx', () => {
					const row = fx( 'border' );
					const card = this.item( row, 'ds-fx__card is-wide', 'div' );

					card.style.border = row.css;
					card.append( el( 'span', '', row.css ), el( 'code', 'ds-fx__code', '$border' ) );
					this.paintSurface( [ card ], surface() );
					return [ card ];
				} ),
				this.section( 'Overlay', 'A layer over an image, so text on it can be read.' ),
				this.knobs( [ this.knob( 'Opacity', 'effects.overlay', { unit: '%', min: 0, max: 100 } ), this.colorKnob( 'Overlay color', 'overlayColor', false ) ], [ 'effects' ] ),
				this.liveEl( 'ds-fx', () => {
					const row = fx( 'overlay' );
					const card = this.item( row, 'ds-fx__photo', 'div' );
					const layer = el( 'span', 'ds-fx__layer', 'Text on a photo' );
					const colors = view.rows.colors.filter( ( c ) => ds.DesignView.isHex( c.color ) ).map( ( c ) => c.color );

					card.style.background = 'linear-gradient(120deg, ' + ( colors[ 1 ] || '#e94560' ) + ', ' + ( colors[ 2 ] || colors[ 0 ] || '#8b6cf0' ) + ' 60%, ' + ( colors[ 0 ] || '#1a1a2e' ) + ')';
					layer.style.background = row.css;
					card.append( layer );
					return [ card ];
				} ),
				this.section( 'Transition', 'How fast hovers and small movements are. Point at the button.' ),
				this.knobs( [ this.knob( 'Speed', 'effects.speed', { unit: 'ms', min: 0, max: 2000, help: '150-250 feels quick.' } ) ], [ 'effects' ] ),
				this.liveEl( 'ds-fx', () => {
					const row = fx( 'transition' );
					const button = this.item( row, 'ds-fx__try' );

					button.textContent = 'Hover me · ' + row.css;
					button.style.transition = 'transform ' + row.css + ', box-shadow ' + row.css;
					return [ button ];
				} ),
			];
		}

		paintSurface( nodes, color ) {
			const dark = ds.DesignScale.contrast( color, '#ffffff' ) > ds.DesignScale.contrast( color, '#000000' );

			nodes.forEach( ( node ) => {
				node.style.background = color;
				node.style.color = dark ? '#fff' : '#1a1a1a';
			} );
		}

		// ---- Output ----

		output() {
			const pre = el( 'pre', 'ds-out__code' );
			const note = el( 'p', 'ds-board__note' );
			const copy = el( 'button', 'ds-btn', 'Copy' );
			const bar = el( 'div', 'ds-out__bar' );
			let timer = null;
			let asked = 0;
			const load = async () => {
				const mine = ++asked;

				try {
					const result = await this.view.preview();

					if ( mine === asked ) {
						pre.textContent = result.block;
						pre.classList.remove( 'is-error' );
						note.textContent = this.view.dirty ? 'With your unsaved changes: Save writes exactly this.' : 'Saved: this is what the file holds now.';
					}
				} catch ( error ) {
					if ( mine === asked ) {
						pre.classList.add( 'is-error' );
						note.textContent = error.message || 'Could not make the output.';
					}
				}
			};

			copy.type = 'button';
			copy.addEventListener( 'click', () => ds.DesignView.copy( pre.textContent ) );
			pre.textContent = 'Making it…';
			bar.append( el( 'code', 'ds-out__file', 'themes/desk-theme/styles/_tokens.scss' ), copy );
			this.syncs.push( () => {
				clearTimeout( timer );
				timer = setTimeout( load, 400 );
			} );
			load();

			return [
				this.section( 'Output', 'The whole design system as Save writes it: one block in styles/_tokens.scss, compiled into main.css. Point Claude at that file to build with these tokens.' ),
				bar,
				note,
				pre,
			];
		}
	}

	ds.DesignBoard = DesignBoard;
} )( window.DeskStudio );
