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

		colorRow( data ) {
			const row = el( 'div', 'ds-design__row' );
			const picker = el( 'input', 'ds-design__picker' );
			const hex = input( data.color, '#1a1a2e', 'ds-design__hex' );
			const name = input( data.name, 'Label', 'ds-design__name' );
			const slug = input( data.slug, 'code-name', 'ds-design__slug' );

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
			row.append( picker, hex, name, slug, this.removeButton( row ) );
			return row;
		}

		fontRow( data ) {
			const row = el( 'div', 'ds-design__row' );
			const stack = input( data.fontFamily, "Georgia, 'Times New Roman', serif", 'ds-design__stack' );
			const name = input( data.name, 'Label', 'ds-design__name' );
			const slug = input( data.slug, 'code-name', 'ds-design__slug' );
			const sample = el( 'span', 'ds-design__sample', 'Aa Bb 123' );

			const updateSample = () => {
				sample.style.fontFamily = stack.value;
			};

			stack.addEventListener( 'input', updateSample );
			updateSample();

			row.dataset.kind = 'font';
			row.append( sample, stack, name, slug, this.removeButton( row ) );
			return row;
		}

		collect() {
			const value = ( row, selector ) => row.querySelector( selector ).value.trim();

			return {
				colors: [ ...this.colors.children ].map( ( row ) => ( {
					color: value( row, '.ds-design__hex' ),
					name: value( row, '.ds-design__name' ),
					slug: value( row, '.ds-design__slug' ),
				} ) ),
				fonts: [ ...this.fonts.children ].map( ( row ) => ( {
					fontFamily: value( row, '.ds-design__stack' ),
					name: value( row, '.ds-design__name' ),
					slug: value( row, '.ds-design__slug' ),
				} ) ),
			};
		}

		async save() {
			this.setStatus( 'Saving...' );

			try {
				const result = await ds.Api.saveDesign( this.collect() );

				if ( result.compile && result.compile.error ) {
					this.setStatus( 'Saved, but SCSS has an error: ' + result.compile.error, true );
				} else {
					this.setStatus( 'Saved' );
				}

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
