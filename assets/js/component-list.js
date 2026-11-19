( function ( ds ) {
	'use strict';

	// The Components list in the left panel. Calls onOpen( component ) when one is clicked.
	class ComponentList {
		constructor( container, newButton, onOpen ) {
			this.container = container;
			this.onOpen = onOpen;
			this.buttons = new Map();

			this.row = null;
			newButton.addEventListener( 'click', () => this.showInput() );
		}

		async load() {
			const components = await ds.Api.components();
			this.buttons.clear();

			if ( ! components.length ) {
				this.container.textContent = 'No components yet.';
				return;
			}

			this.container.replaceChildren( ...components.map( ( item ) => this.build( item ) ) );
		}

		build( component ) {
			const button = document.createElement( 'button' );
			button.type = 'button';
			button.className = 'ds-item';
			button.textContent = component.name;
			button.addEventListener( 'click', () => this.onOpen( component ) );
			this.buttons.set( component.name, button );
			return button;
		}

		setActive( name ) {
			this.active = name;
			this.buttons.forEach( ( button, n ) => button.classList.toggle( 'is-active', n === name ) );
		}

		// A small input at the top of the list instead of a browser pop-up.
		showInput() {
			if ( this.row ) {
				this.row.querySelector( 'input' ).focus();
				return;
			}

			const row = document.createElement( 'div' );
			const input = document.createElement( 'input' );
			const message = document.createElement( 'div' );

			row.className = 'ds-newrow';
			input.type = 'text';
			input.placeholder = 'component-name';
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

			input.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Escape' ) {
					close();
				} else if ( event.key === 'Enter' ) {
					event.preventDefault();
					this.create( input.value.trim(), message, close );
				}
			} );

			input.addEventListener( 'blur', () => {
				if ( ! input.value.trim() ) {
					close();
				}
			} );
		}

		async create( name, message, close ) {
			if ( ! name ) {
				return;
			}

			try {
				const result = await ds.Api.createComponent( name );
				close();
				await this.load();
				this.onOpen( { name: result.name, files: result.files }, result.compile );
			} catch ( error ) {
				message.textContent = error.message || 'Could not create the component.';
				message.classList.add( 'is-error' );
			}
		}
	}

	ds.ComponentList = ComponentList;
} )( window.DeskStudio );
