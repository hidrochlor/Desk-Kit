( function ( ds ) {
	'use strict';

	// The code editor inside a full-screen view (Templates, Artefacts): one editor and,
	// when a thing has several files (header: HTML, Styles, Script), a tab for each.
	// It has nothing to do with the bottom panes, so the canvas and Structure stay as they are.
	class FileView {
		constructor( el, settings, onSaved ) {
			this.tabs = el.querySelector( '.ds-view__tabs' );
			this.pane = new ds.EditorPane( {
				root: el.querySelector( '.ds-slot' ),
				settings,
				onSaved,
			} );
			this.files = [];
		}

		// files: [ { label, path } ]. Opens the first one.
		async show( files ) {
			if ( ! files.length || ! ( await this.pane.open( files[ 0 ].path ) ) ) {
				return false;
			}

			this.files = files;
			this.renderTabs( files[ 0 ].path );
			return true;
		}

		renderTabs( activePath ) {
			this.tabs.hidden = this.files.length < 2;
			this.tabs.replaceChildren(
				...this.files.map( ( file ) => {
					const tab = document.createElement( 'button' );

					tab.type = 'button';
					tab.className = 'ds-view__tab' + ( file.path === activePath ? ' is-active' : '' );
					tab.textContent = file.label;
					tab.title = file.path;
					tab.addEventListener( 'click', async () => {
						if ( file.path !== this.pane.path && ( await this.pane.open( file.path ) ) ) {
							this.renderTabs( file.path );
						}
					} );
					return tab;
				} )
			);
		}

		refresh() {
			this.pane.refresh();
		}
	}

	ds.FileView = FileView;
} )( window.DeskStudio );
