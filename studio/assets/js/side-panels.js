( function ( ds ) {
	'use strict';

	// The icon rail on the left and the panel it opens. Clicking the open icon hides the panel.
	class SidePanels {
		constructor( root, first ) {
			this.root = root;
			this.side = root.querySelector( '#ds-side' );
			this.buttons = [ ...root.querySelectorAll( '.ds-rail__btn[data-panel]' ) ];
			this.lastClick = 0;

			this.buttons.forEach( ( button ) => button.addEventListener( 'click', () => this.toggle( button.dataset.panel ) ) );
			this.show( first );
		}

		current() {
			const active = this.buttons.find( ( button ) => button.classList.contains( 'is-active' ) );
			return active ? active.dataset.panel : null;
		}

		// From a click. A double click should not open and then close the panel again.
		toggle( name ) {
			if ( Date.now() - this.lastClick < 400 ) {
				return;
			}

			this.lastClick = Date.now();

			if ( ! this.root.classList.contains( 'no-side' ) && this.current() === name ) {
				this.root.classList.add( 'no-side' );
				this.buttons.forEach( ( button ) => button.classList.remove( 'is-active' ) );
				return;
			}

			this.show( name );
		}

		show( name ) {
			this.root.classList.remove( 'no-side' );
			this.buttons.forEach( ( button ) => button.classList.toggle( 'is-active', button.dataset.panel === name ) );
			this.side.querySelectorAll( '.ds-side__panel' ).forEach( ( panel ) => {
				panel.hidden = panel.dataset.panel !== name;
			} );
		}
	}

	ds.SidePanels = SidePanels;
} )( window.DeskStudio );
