( function ( ds ) {
	'use strict';

	// The code editor inside a full-screen view (Templates, Artefacts): one editor and,
	// when a thing has several files (header: HTML, Styles, Script), a tab for each.
	// A tab can also be a panel instead of a file ({ label, panel: () => Node }), e.g. the
	// header's Menu tab. It has nothing to do with the bottom panes, so the canvas and
	// Structure stay as they are.
	class FileView {
		constructor( el, settings, onSaved ) {
			this.tabs = el.querySelector( '.ds-view__tabs' );
			this.slot = el.querySelector( '.ds-slot' );
			this.pane = new ds.EditorPane( {
				root: this.slot,
				settings,
				onSaved,
			} );
			this.panel = document.createElement( 'div' );
			this.panel.className = 'ds-view__panel';
			this.panel.hidden = true;
			el.append( this.panel );
			this.files = [];
		}

		// files: [ { label, path } | { label, panel } ]. Opens the first file.
		async show( files ) {
			const first = files.find( ( file ) => file.path );

			if ( ! first || ! ( await this.pane.open( first.path ) ) ) {
				return false;
			}

			this.files = files;
			this.showCode();
			this.renderTabs( first );
			return true;
		}

		showCode() {
			this.slot.style.display = '';
			this.panel.hidden = true;
			this.panel.replaceChildren();
		}

		showPanel( tab ) {
			this.slot.style.display = 'none';
			this.panel.hidden = false;
			this.panel.replaceChildren( tab.panel() );
			this.renderTabs( tab );
		}

		renderTabs( active ) {
			this.tabs.hidden = this.files.length < 2;
			this.tabs.replaceChildren(
				...this.files.map( ( file ) => {
					const tab = document.createElement( 'button' );

					tab.type = 'button';
					tab.className = 'ds-view__tab' + ( file === active ? ' is-active' : '' );
					tab.textContent = file.label;
					tab.title = file.path || file.label;
					tab.addEventListener( 'click', async () => {
						if ( file.panel ) {
							this.showPanel( file );
						} else if ( await this.pane.open( file.path ) ) {
							this.showCode();
							this.renderTabs( file );
						}
					} );
					return tab;
				} )
			);
		}

		refresh() {
			this.pane.refresh();
		}

		// Scrolls to a line and selects it (an Artefacts search hit). The keyboard stays where it is.
		goToLine( line ) {
			const cm = this.pane.cm;

			this.pane.goToLine( line, false );

			if ( cm && line > 0 && line <= cm.lineCount() ) {
				cm.setSelection( { line: line - 1, ch: 0 }, { line: line - 1, ch: cm.getLine( line - 1 ).length } );
			}
		}
	}

	ds.FileView = FileView;
} )( window.DeskStudio );
