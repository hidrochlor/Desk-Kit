( function ( ds ) {
	'use strict';

	// Parts: the sections in parts/ (hero, card, testimonial, header, footer). One name, three files.
	// No list of its own any more: Structure opens them, Templates shows header and footer.
	class PartStore {
		constructor() {
			this.items = [];
		}

		async load() {
			this.items = await ds.Api.components();
		}

		find( name ) {
			return this.items.find( ( item ) => item.name === name ) || null;
		}
	}

	ds.PartStore = PartStore;
} )( window.DeskStudio );
