( function ( ds ) {
	'use strict';

	const el = ( ...args ) => ds.FieldEditor.el( ...args );

	// The Menu tab of the header (or footer) in the Templates view: the links of its menu.
	// Add a page from the list (Home, the real pages, content type archives) or a custom link,
	// rename, reorder (up/down), open in a new tab, remove; Save writes them into the part file
	// (so they deploy). Links are addresses (/about/, #contact, https://...).
	class MenuEditor {
		static ICONS = {
			up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
			down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
			trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
		};

		// onSaved( path ): the part file changed (the canvas reloads, open copies update).
		constructor( part, { onSaved } ) {
			this.part = part;
			this.onSaved = onSaved;
			this.el = el( 'div', 'ds-menued' );
			this.el.append( el( 'p', 'ds-note', 'Loading…' ) );
			this.load();
		}

		async load() {
			try {
				this.data = await ds.Api.menus( this.part );
			} catch ( error ) {
				this.el.replaceChildren( el( 'p', 'ds-note', error.message || 'Could not read the menu.' ) );
				return;
			}

			this.render();
		}

		render() {
			const { menus } = this.data;

			if ( ! menus.length ) {
				this.el.replaceChildren( el( 'p', 'ds-note', 'The ' + this.part + ' has no menu (Navigation block) to fill.' ) );
				return;
			}

			this.el.replaceChildren( ...menus.map( ( menu ) => this.menuCard( menu ) ) );
		}

		menuCard( menu ) {
			const links = menu.links.map( ( link ) => ( { ...link } ) );
			const card = el( 'section', 'ds-menued__card' );
			const head = el( 'header', 'ds-menued__head' );
			const status = el( 'span', 'ds-hub__status' );
			const save = el( 'button', 'ds-btn ds-btn--primary', 'Save menu' );
			const list = el( 'div', 'ds-menued__list' );

			const changed = () => {
				status.textContent = 'Unsaved changes';
				status.classList.remove( 'is-error' );
			};

			const draw = ( focusIndex = -1 ) => {
				if ( ! links.length ) {
					list.replaceChildren( el( 'p', 'ds-menued__empty', 'No links yet: the menu shows nothing. Add a page below.' ) );
					return;
				}

				list.replaceChildren( ...links.map( ( link, i ) => this.row( link, i, links, draw, changed ) ) );

				if ( focusIndex >= 0 && list.children[ focusIndex ] ) {
					list.children[ focusIndex ].querySelector( 'input' ).focus();
				}
			};

			head.append( el( 'span', 'ds-menued__title', 'Menu' + ( menu.name ? ' .' + menu.name : '' ) ), status, save );

			// Add: a page from the list, or a custom link.
			const add = el( 'div', 'ds-menued__add' );
			const pages = new ds.Dropdown( {
				options: [ { value: '', label: 'Add a page…' }, ...this.data.suggestions.map( ( s, i ) => ( { value: String( i ), label: s.label + '  ' + s.url } ) ) ],
				value: '',
				onChange: ( value ) => {
					if ( value !== '' ) {
						const s = this.data.suggestions[ Number( value ) ];

						links.push( { label: s.label, url: s.url, newTab: false } );
						draw();
						changed();
						pages.set( '' );
					}
				},
			} );
			const custom = el( 'button', 'ds-btn', '+ Custom link' );

			custom.type = 'button';
			custom.addEventListener( 'click', () => {
				links.push( { label: '', url: '', newTab: false } );
				draw( links.length - 1 );
				changed();
			} );
			add.append( pages.el, custom );

			save.type = 'button';
			save.addEventListener( 'click', async () => {
				const file = this.data.file;

				// Unsaved edits of the same file in an editor would be overwritten: ask to save them first.
				if ( ds.EditorPane.all.some( ( pane ) => pane.buffers.has( file ) && pane.buffers.get( file ).dirty ) ) {
					status.textContent = 'Save ' + file.split( '/' ).pop() + ' first (it has unsaved changes).';
					status.classList.add( 'is-error' );
					return;
				}

				save.disabled = true;
				status.textContent = 'Saving…';
				status.classList.remove( 'is-error' );

				try {
					this.data = await ds.Api.saveMenu( this.part, menu.index, links );
					this.onSaved( file );
					this.render();
					const fresh = this.el.querySelectorAll( '.ds-menued__card' )[ menu.index ];

					if ( fresh ) {
						fresh.querySelector( '.ds-hub__status' ).textContent = 'Saved';
					}
				} catch ( error ) {
					save.disabled = false;
					status.textContent = error.message || 'Could not save.';
					status.classList.add( 'is-error' );
				}
			} );

			card.append( head, list, add );

			if ( menu.other ) {
				card.append( el( 'p', 'ds-note', 'This menu also has ' + menu.other + ' other item(s) (submenus); they are kept as they are.' ) );
			}

			card.append( el( 'p', 'ds-note ds-menued__hint', 'Saved into ' + this.data.file.split( '/' ).pop() + ', so the menu deploys with the theme. Addresses: /about/ for a page, #contact for a spot on the page, or a full https:// link.' ) );

			draw();
			return card;
		}

		row( link, i, links, draw, changed ) {
			const row = el( 'div', 'ds-menued__row' );
			const label = el( 'input' );
			const url = el( 'input' );
			const tab = el( 'label', 'ds-menued__tab' );
			const box = el( 'input' );

			label.type = 'text';
			label.value = link.label;
			label.placeholder = 'Label';
			label.addEventListener( 'input', () => {
				link.label = label.value;
				changed();
			} );

			url.type = 'text';
			url.value = link.url;
			url.placeholder = '/about/';
			url.spellcheck = false;
			url.className = 'ds-menued__url';
			url.addEventListener( 'input', () => {
				link.url = url.value;
				changed();
			} );

			box.type = 'checkbox';
			box.checked = link.newTab;
			box.addEventListener( 'change', () => {
				link.newTab = box.checked;
				changed();
			} );
			tab.title = 'Open in a new tab';
			tab.append( box, document.createTextNode( 'New tab' ) );

			const move = ( step ) => {
				const j = i + step;

				if ( j >= 0 && j < links.length ) {
					[ links[ i ], links[ j ] ] = [ links[ j ], links[ i ] ];
					draw();
					changed();
				}
			};

			const up = this.icon( 'up', 'Move up', () => move( -1 ) );
			const down = this.icon( 'down', 'Move down', () => move( 1 ) );

			up.disabled = i === 0;
			down.disabled = i === links.length - 1;

			row.append(
				up,
				down,
				label,
				url,
				tab,
				this.icon( 'trash', 'Remove', () => {
					links.splice( i, 1 );
					draw();
					changed();
				} )
			);
			return row;
		}

		icon( name, title, onClick ) {
			const button = el( 'button', 'ds-card__action' );

			button.type = 'button';
			button.title = title;
			button.innerHTML = '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true">' + MenuEditor.ICONS[ name ] + '</svg>';
			button.addEventListener( 'click', onClick );
			return button;
		}
	}

	ds.MenuEditor = MenuEditor;
} )( window.DeskStudio );
