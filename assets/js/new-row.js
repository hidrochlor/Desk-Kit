( function ( ds ) {
	'use strict';

	// A small "type a name" input that opens above a list when its + button is pressed.
	// create( value ) returns a promise; if it throws, the message is shown under the input.
	class NewRow {
		constructor( container, button, { placeholder, create } ) {
			this.container = container;
			this.placeholder = placeholder;
			this.create = create;
			this.row = null;

			button.addEventListener( 'click', () => this.show() );
		}

		show() {
			if ( this.row ) {
				this.row.querySelector( 'input' ).focus();
				return;
			}

			const row = document.createElement( 'div' );
			const input = document.createElement( 'input' );
			const message = document.createElement( 'div' );

			row.className = 'ds-newrow';
			input.type = 'text';
			input.placeholder = this.placeholder;
			input.spellcheck = false;
			message.className = 'ds-newrow__msg';
			message.textContent = 'Enter to create, Esc to cancel';
			row.append( input, message );
			this.container.before( row );
			this.row = row;
			input.focus();

			const close = () => {
				row.remove();
				this.row = null;
			};

			input.addEventListener( 'keydown', async ( event ) => {
				if ( event.key === 'Escape' ) {
					close();
				} else if ( event.key === 'Enter' && input.value.trim() ) {
					event.preventDefault();

					try {
						await this.create( input.value.trim() );
						close();
					} catch ( error ) {
						message.textContent = error.message || 'Could not create it.';
						message.classList.add( 'is-error' );
					}
				}
			} );

			input.addEventListener( 'blur', () => {
				if ( ! input.value.trim() ) {
					close();
				}
			} );
		}
	}

	ds.NewRow = NewRow;
} )( window.DeskStudio );
