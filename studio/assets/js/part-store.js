( function ( ds ) {
	'use strict';

	// Parts (sections in parts/: hero, card, header, footer) and components (reusable pieces in
	// components/: car-card, cta), one list. Both have the same files (html, scss, js), so Studio
	// opens, edits and styles a component exactly like a part. A component also has kind
	// 'component', a title, its properties and how often it is used.
	class PartStore {
		constructor() {
			this.items = [];
		}

		async load() {
			const [ parts, components ] = await Promise.all( [ ds.Api.parts(), ds.Api.library() ] );

			this.items = [ ...parts.map( ( part ) => ( { ...part, kind: 'part' } ) ), ...components ];
		}

		find( name ) {
			return this.items.find( ( item ) => item.name === name ) || null;
		}

		// Components only (the Components panel).
		components() {
			return this.items.filter( ( item ) => item.kind === 'component' );
		}

		isComponent( name ) {
			const item = this.find( name );
			return Boolean( item && item.kind === 'component' );
		}
	}

	ds.PartStore = PartStore;
} )( window.DeskStudio );
