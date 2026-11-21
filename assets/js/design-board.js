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
	// - Colors: the swatches, then a contrast grid (each color as text on each color as background).
	// - Fonts: every font with each weight it has a file for.
	// - Text: the size ladder at real size for a screen width you pick (a slider from phone to
	//   wide desktop), then each text style as a sample.
	// Clicking a token here opens it in the list on the right.
	class DesignBoard {
		static WIDTHS = [
			[ 390, 'Phone' ],
			[ 768, 'Tablet' ],
			[ 1024, 'Laptop' ],
			[ 1280, 'Desktop' ],
		];

		static SAMPLE = 'The quick brown fox jumps over the lazy dog';
		static PARAGRAPH = 'Good design is as little design as possible. Less, but better, because it concentrates on the essential aspects, and the products are not burdened with non-essentials.';

		// A size step at a screen width, in px (the clamp() the site uses, worked out here).
		static sizeAt( size, width ) {
			const min = Number( size.min ) || 0;
			const max = Number( size.max ) || 0;
			const t = ( width - ds.TextFields.VIEW_MIN ) / ( ds.TextFields.VIEW_MAX - ds.TextFields.VIEW_MIN );

			return Math.round( ( min + ( max - min ) * Math.min( 1, Math.max( 0, t ) ) ) * 10 ) / 10;
		}

		// WCAG contrast ratio of two hex colors (1 to 21).
		static contrast( a, b ) {
			const lum = ( hex ) => {
				const rgb = ds.DesignBoard.rgb( hex );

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

		constructor( root, view ) {
			this.root = root;
			this.view = view;
			this.width = 1280;

			try {
				this.width = Number( window.localStorage.getItem( 'deskStudioBoardWidth' ) ) || 1280;
			} catch ( error ) {
				// Private window: start at desktop.
			}
		}

		render() {
			const menu = this.view.menu;
			const parts = menu === 'colors' ? this.colors() : menu === 'fonts' ? this.fonts() : this.text();

			this.root.replaceChildren( ...parts );
		}

		// A clickable token on the board: opens it on the right.
		item( row, className ) {
			const node = el( 'button', className + ( row.key === this.view.selected ? ' is-active' : '' ) );

			node.type = 'button';
			node.addEventListener( 'click', () => this.view.select( row.key, true ) );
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

		// ---- Colors ----

		colors() {
			const rows = this.view.rows.colors;
			const swatches = el( 'div', 'ds-board__swatches' );

			rows.forEach( ( row ) => {
				const card = this.item( row, 'ds-board__swatch' );
				const chip = el( 'span', 'ds-board__chip' );
				const used = this.view.usageOf( row );

				chip.style.background = ds.DesignView.isHex( row.color ) ? row.color : 'transparent';
				card.append(
					chip,
					el( 'span', 'ds-board__name', row.name || 'New color' ),
					el( 'code', 'ds-board__code', ( this.view.codeOf( row ) || '—' ) + '  ' + ( row.color || '' ) ),
					el( 'span', 'ds-board__meta', used ? used.count + ( used.count === 1 ? ' use' : ' uses' ) : 'unused' )
				);
				swatches.append( card );
			} );

			const parts = [ this.section( 'Palette', 'Every color the site uses by name.' ), swatches ];

			if ( rows.length > 1 ) {
				parts.push(
					this.section( 'Contrast', 'Text color (rows) on background color (columns). AA = fine for body text (4.5 and up). Large = only for big or bold text (3 and up). A cross = hard to read.' ),
					this.contrastGrid( rows )
				);
			}

			return parts;
		}

		contrastGrid( rows ) {
			const valid = rows.filter( ( row ) => ds.DesignView.isHex( row.color ) );
			const grid = el( 'div', 'ds-board__grid' );

			grid.style.gridTemplateColumns = '110px repeat(' + valid.length + ', minmax( 86px, 1fr ))';
			grid.append( el( 'span', 'ds-board__corner', 'text ↓  on →' ) );
			valid.forEach( ( bg ) => grid.append( el( 'span', 'ds-board__colhead', bg.name || 'New' ) ) );

			valid.forEach( ( fg ) => {
				grid.append( el( 'span', 'ds-board__rowhead', fg.name || 'New' ) );

				valid.forEach( ( bg ) => {
					const cell = el( 'span', 'ds-board__cell' );

					if ( fg === bg ) {
						cell.classList.add( 'is-same' );
						grid.append( cell );
						return;
					}

					const ratio = DesignBoard.contrast( fg.color, bg.color );
					const grade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'Large' : '✕';

					cell.style.background = bg.color;
					cell.style.color = fg.color;
					cell.title = ( fg.name || 'Text' ) + ' on ' + ( bg.name || 'background' ) + ': ' + ratio.toFixed( 2 ) + ' : 1';
					cell.append( el( 'span', 'ds-board__aa', 'Aa' ), el( 'span', 'ds-board__grade is-' + grade.toLowerCase().replace( '✕', 'fail' ), grade + ' ' + ( Math.floor( ratio * 10 ) / 10 ).toFixed( 1 ) ) );
					grid.append( cell );
				} );
			} );

			return grid;
		}

		// ---- Fonts ----

		fonts() {
			const list = el( 'div', 'ds-board__fonts' );

			this.view.rows.fonts.forEach( ( row ) => {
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
					el( 'span', 'ds-board__meta', row.family ? row.family + ' · ' + row.faces.length + ( row.faces.length === 1 ? ' file · ' : ' files · ' ) + ds.FontFields.size( total ) : 'Device fonts: ' + stack )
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
				list.append( card );
			} );

			return [ this.section( 'Fonts', 'Each font with the weights it has files for. A device font shows Regular and Bold as the visitor\'s computer draws them.' ), list ];
		}

		// ---- Text ----

		widthBar() {
			const bar = el( 'div', 'ds-board__widthbar' );
			const presets = el( 'div', 'ds-seg' );
			const slider = el( 'input', 'ds-board__slider' );
			const readout = el( 'span', 'ds-board__readout', this.width + ' px wide' );

			DesignBoard.WIDTHS.forEach( ( [ width, label ] ) => {
				const button = el( 'button', 'ds-board__preset' + ( this.width === width ? ' is-active' : '' ), label );

				button.type = 'button';
				button.title = width + ' px';
				button.addEventListener( 'click', () => this.setWidth( width ) );
				presets.append( button );
			} );

			slider.type = 'range';
			slider.min = 320;
			slider.max = 1440;
			slider.step = 10;
			slider.value = this.width;
			slider.title = 'Screen width: drag to see the sizes grow and shrink';
			slider.addEventListener( 'input', () => this.setWidth( Number( slider.value ), true ) );

			bar.append( presets, slider, readout );
			return bar;
		}

		setWidth( width, sliding = false ) {
			this.width = width;

			try {
				window.localStorage.setItem( 'deskStudioBoardWidth', String( width ) );
			} catch ( error ) {
				// Not kept: fine.
			}

			if ( sliding ) {
				// Keep the slider being dragged: only redraw what follows it.
				this.root.querySelector( '.ds-board__readout' ).textContent = width + ' px wide';
				this.root.querySelectorAll( '.ds-board__preset' ).forEach( ( b, i ) => b.classList.toggle( 'is-active', DesignBoard.WIDTHS[ i ][ 0 ] === width ) );
				this.root.querySelector( '.ds-board__textbody' ).replaceWith( this.textBody() );
				return;
			}

			this.render();
		}

		text() {
			return [ this.section( 'Text', 'Sizes and styles at the screen width below. Steps with a different phone and desktop size grow smoothly in between.' ), this.widthBar(), this.textBody() ];
		}

		textBody() {
			const body = el( 'div', 'ds-board__textbody' );
			const view = this.view;
			const bodyFont = view.rows.fonts.find( ( row ) => view.slugOf( row ) === 'body' ) || view.rows.fonts[ 0 ];
			const ladder = el( 'div', 'ds-board__ladder' );

			view.rows.sizes.forEach( ( row ) => {
				const step = this.item( row, 'ds-board__step' );
				const px = DesignBoard.sizeAt( row, this.width );
				const meta = el( 'span', 'ds-board__stepmeta' );
				const sample = el( 'span', 'ds-board__stepsample', DesignBoard.SAMPLE );

				meta.append( el( 'span', 'ds-board__name', row.name || 'New size' ), el( 'code', 'ds-board__code', view.codeOf( row ) || '—' ), el( 'span', 'ds-board__px', px + ' px' ), el( 'span', 'ds-board__meta', ds.TextFields.sizeLabel( row ) ) );
				sample.style.fontSize = px + 'px';
				sample.style.fontFamily = bodyFont ? ds.FontFields.stackOf( bodyFont ) : '';
				step.append( meta, sample );
				ladder.append( step );
			} );

			if ( ! view.rows.sizes.length ) {
				ladder.append( el( 'p', 'ds-board__empty', 'No sizes yet: start with the standard scale on the right.' ) );
			}

			const styles = el( 'div', 'ds-board__styles' );

			view.rows.styles.forEach( ( row ) => {
				const card = this.item( row, 'ds-board__style' );
				const css = ds.TextFields.styleCss( row, view );
				const size = view.rows.sizes.find( ( s ) => view.slugOf( s ) === row.size );
				const long = [ 'body', 'lead', 'small' ].includes( view.slugOf( row ) );
				const sample = el( 'span', 'ds-board__stylesample', long ? DesignBoard.PARAGRAPH : row.uppercase ? 'Section label' : DesignBoard.SAMPLE );
				const spec = [
					row.name || 'New style',
					row.font ? view.nameOf( 'fonts', row.font ) : '',
					size ? ( size.name || size.slug ) + ' ' + DesignBoard.sizeAt( size, this.width ) + 'px' : '',
					row.weight,
					row.lineHeight ? 'line ' + row.lineHeight : '',
					row.letterSpacing ? row.letterSpacing + 'em' : '',
					row.uppercase ? 'caps' : '',
				].filter( Boolean );

				Object.assign( sample.style, css );

				if ( size ) {
					sample.style.fontSize = DesignBoard.sizeAt( size, this.width ) + 'px';
				}

				card.append( el( 'span', 'ds-board__spec', spec.join( ' · ' ) ), sample, el( 'code', 'ds-board__code', view.codeOf( row ) || '' ) );
				styles.append( card );
			} );

			if ( ! view.rows.styles.length ) {
				styles.append( el( 'p', 'ds-board__empty', 'No text styles yet.' ) );
			}

			body.append( this.section( 'Sizes' ), ladder, this.section( 'Styles' ), styles );
			return body;
		}
	}

	ds.DesignBoard = DesignBoard;
} )( window.DeskStudio );
