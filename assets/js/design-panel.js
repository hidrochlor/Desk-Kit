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

	function input( value, placeholder, className ) {
		const node = el( 'input', className );
		node.type = 'text';
		node.value = value || '';
		node.placeholder = placeholder || '';
		node.spellcheck = false;
		return node;
	}

	// Slides over the canvas: edit colors and fonts, save writes theme.json and the SCSS tokens.
	class DesignPanel {
		constructor( root, onSaved ) {
			this.root = root;
			this.onSaved = onSaved;
			this.colors = root.querySelector( '.ds-design__colors' );
			this.fonts = root.querySelector( '.ds-design__fonts' );
			this.statusEl = root.querySelector( '.ds-design__status' );

			root.querySelector( '.ds-design__add-color' ).addEventListener( 'click', () => this.colors.append( this.colorRow( {} ) ) );
			root.querySelector( '.ds-design__add-font' ).addEventListener( 'click', () => this.fonts.append( this.fontRow( {} ) ) );
			root.querySelector( '.ds-design__save' ).addEventListener( 'click', () => this.save() );
		}

		async open() {
			this.setStatus( 'Loading...' );

			try {
				const data = await ds.Api.design();
				this.colors.replaceChildren( ...data.colors.map( ( row ) => this.colorRow( row ) ) );
				this.fonts.replaceChildren( ...data.fonts.map( ( row ) => this.fontRow( row ) ) );
				this.setStatus( '' );
			} catch ( error ) {
				this.setStatus( error.message || 'Could not load.', true );
			}
		}

		removeButton( row ) {
			const button = el( 'button', 'ds-btn', 'Remove' );
			button.type = 'button';
			button.addEventListener( 'click', () => row.remove() );
			return button;
		}

		// "Dark Blue" -> "dark-blue": the code name SCSS uses.
		static slugify( text ) {
			return String( text )
				.toLowerCase()
				.replace( /[^a-z0-9]+/g, '-' )
				.replace( /^[^a-z]+|-+$/g, '' )
				.slice( 0, 31 );
		}

		// One Name box. The code name ($color-x) is shown beside it, not typed. A saved row keeps
		// its code name even if the Name changes, so styles that use it never break. A new row
		// takes its code name from the Name as you type.
		nameWithCode( row, data, prefix ) {
			const name = input( data.name, prefix === 'color' ? 'e.g. Primary' : 'e.g. Heading', 'ds-design__name' );
			const code = el( 'code', 'ds-design__code' );
			const locked = Boolean( data.slug );

			row.dataset.slug = data.slug || '';

			const update = () => {
				const slug = locked ? data.slug : DesignPanel.slugify( name.value );

				row.dataset.slug = slug;
				code.textContent = slug ? '$' + prefix + '-' + slug : '';
				code.title = slug
					? 'In SCSS: $' + prefix + '-' + slug + '  or  var(--' + prefix + '-' + slug + ')' + ( locked ? '. Fixed once saved.' : '' )
					: '';
			};

			name.addEventListener( 'input', update );
			update();

			return [ name, code ];
		}

		colorRow( data ) {
			const row = el( 'div', 'ds-design__row' );
			const picker = el( 'input', 'ds-design__picker' );
			const hex = input( data.color, '#1a1a2e', 'ds-design__hex' );

			picker.type = 'color';

			// The picker only understands 6-digit hex. Keep both in step when possible.
			const toPicker = () => {
				if ( /^#[0-9a-f]{6}$/i.test( hex.value ) ) {
					picker.value = hex.value;
				}
			};

			picker.addEventListener( 'input', () => {
				hex.value = picker.value;
			} );
			hex.addEventListener( 'input', toPicker );
			toPicker();

			row.dataset.kind = 'color';
			row.append( picker, hex, ...this.nameWithCode( row, data, 'color' ), this.removeButton( row ) );
			return row;
		}

		fontRow( data ) {
			const row = el( 'div', 'ds-design__row' );
			const stack = input( data.fontFamily, "Georgia, 'Times New Roman', serif", 'ds-design__stack' );
			const sample = el( 'span', 'ds-design__sample', 'Aa Bb 123' );

			const updateSample = () => {
				sample.style.fontFamily = stack.value;
			};

			stack.addEventListener( 'input', updateSample );
			updateSample();

			row.dataset.kind = 'font';
			row.append( sample, ...this.nameWithCode( row, data, 'font' ), stack, this.removeButton( row ) );
			return row;
		}

		collect() {
			const value = ( row, selector ) => row.querySelector( selector ).value.trim();

			return {
				colors: [ ...this.colors.children ].map( ( row ) => ( {
					color: value( row, '.ds-design__hex' ),
					name: value( row, '.ds-design__name' ),
					slug: row.dataset.slug,
				} ) ),
				fonts: [ ...this.fonts.children ].map( ( row ) => ( {
					fontFamily: value( row, '.ds-design__stack' ),
					name: value( row, '.ds-design__name' ),
					slug: row.dataset.slug,
				} ) ),
			};
		}

		async save() {
			this.setStatus( 'Saving...' );

			try {
				const result = await ds.Api.saveDesign( this.collect() );
				const error = result.compile && result.compile.error;

				// Reload so new rows show their code names as fixed.
				await this.open();
				this.setStatus( error ? 'Saved, but SCSS has an error: ' + error : 'Saved', Boolean( error ) );
				this.onSaved();
			} catch ( error ) {
				this.setStatus( error.message || 'Save failed.', true );
			}
		}

		setStatus( text, isError = false ) {
			this.statusEl.textContent = text;
			this.statusEl.classList.toggle( 'is-error', isError );
		}
	}

	ds.DesignPanel = DesignPanel;
} )( window.DeskStudio );
