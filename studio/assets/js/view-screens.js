( function ( ds ) {
	'use strict';

	// Full-screen views (Templates, Artefacts). They cover everything right of the rail but stay
	// inside Studio. The canvas, Structure and bottom panes underneath are left exactly as they were.
	// Close with the X, Esc, the same rail icon again, or by picking Structure/Components.
	class ViewScreens {
		constructor( root, sidePanels, onShow ) {
			this.root = root;
			this.sidePanels = sidePanels;
			this.onShow = onShow;
			this.views = [ ...root.querySelectorAll( '.ds-view' ) ];
			this.onClose = () => {}; // fn( name ) when a view stops showing
			this.buttons = [ ...root.querySelectorAll( '.ds-rail__btn[data-view]' ) ];
			this.current = null;

			this.buttons.forEach( ( button ) => {
				button.addEventListener( 'click', () => ( this.current === button.dataset.view ? this.close() : this.show( button.dataset.view ) ) );
			} );

			// A side panel icon while a view is open: go back to the canvas with that panel showing.
			root.querySelectorAll( '.ds-rail__btn[data-panel]' ).forEach( ( button ) => {
				button.addEventListener(
					'click',
					( event ) => {
						if ( this.current ) {
							event.stopImmediatePropagation();
							this.close();
							this.sidePanels.show( button.dataset.panel );
						}
					},
					{ capture: true }
				);
			} );

			root.querySelectorAll( '[data-view-close]' ).forEach( ( button ) => button.addEventListener( 'click', () => this.close() ) );

			document.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Escape' && this.current && ! event.defaultPrevented && ! root.querySelector( '.ds-modal:not([hidden])' ) ) {
					this.close();
				}
			} );
		}

		show( name ) {
			if ( this.current && this.current !== name ) {
				this.onClose( this.current );
			}

			this.current = name;
			this.views.forEach( ( view ) => {
				view.hidden = view.dataset.view !== name;
			} );
			this.buttons.forEach( ( button ) => button.classList.toggle( 'is-active', button.dataset.view === name ) );
			this.root.classList.add( 'in-view' );
			this.onShow( name );
		}

		close() {
			const was = this.current;

			this.current = null;
			this.views.forEach( ( view ) => {
				view.hidden = true;
			} );
			this.buttons.forEach( ( button ) => button.classList.remove( 'is-active' ) );
			this.root.classList.remove( 'in-view' );

			if ( was ) {
				this.onClose( was );
			}
		}
	}

	ds.ViewScreens = ViewScreens;
} )( window.DeskStudio );
