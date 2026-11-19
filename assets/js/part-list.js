( function ( ds ) {
	'use strict';

	// Parts: reusable sections (hero, card, testimonial). One name, three files.
	// Header and footer are parts too, but they live under Templates.
	class PartList {
		static RESERVED = [ 'header', 'footer' ];

		constructor( container, newButton, onOpen ) {
			this.container = container;
			this.onOpen = onOpen;
			this.items = []; // every part, including header and footer
			this.buttons = new Map();
			this.active = null;

			new ds.NewRow( container, newButton, {
				placeholder: 'part-name',
				create: async ( name ) => {
					const result = await ds.Api.createComponent( name );
					await this.load();
					this.onOpen( { name: result.name, files: result.files }, result.compile );
				},
			} );
		}

		find( name ) {
			return this.items.find( ( item ) => item.name === name ) || null;
		}

		async load() {
			this.items = await ds.Api.components();
			this.buttons.clear();

			const shown = this.items.filter( ( item ) => ! PartList.RESERVED.includes( item.name ) );

			if ( ! shown.length ) {
				this.container.replaceChildren();
				this.container.textContent = 'No parts yet. Press + to add one.';
				return;
			}

			this.container.replaceChildren( ...shown.map( ( item ) => this.build( item ) ) );
			this.setActive( this.active );
		}

		build( part ) {
			const button = document.createElement( 'button' );

			button.type = 'button';
			button.className = 'ds-item';
			button.textContent = part.name;
			button.addEventListener( 'click', () => this.onOpen( part ) );
			this.buttons.set( part.name, button );
			return button;
		}

		setActive( name ) {
			this.active = name;
			this.buttons.forEach( ( button, n ) => button.classList.toggle( 'is-active', n === name ) );
		}
	}

	ds.PartList = PartList;
} )( window.DeskStudio );
