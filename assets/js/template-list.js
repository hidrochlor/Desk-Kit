( function ( ds ) {
	'use strict';

	// The Templates canvas: an open board of cards, grouped by what they show.
	// Header and footer, Pages (home, page, 404, ...), Blog, then one group per post type with a
	// "has archive" pill and its Archive and Single templates.
	// Clicking a card opens its code beside the board. "Edit with Studio" opens it in the main
	// canvas and Structure. A dashed card is a template that does not exist yet: click to create it.
	class TemplateList {
		static ICONS = {
			home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-9z"/>',
			page: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
			archive: '<rect x="4" y="4" width="16" height="4" rx="1"/><rect x="4" y="10" width="16" height="4" rx="1"/><rect x="4" y="16" width="16" height="4" rx="1"/>',
			single: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/>',
			missing: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 3 3v2M12 17h0"/>',
			part: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
			plus: '<path d="M12 5v14M5 12h14"/>',
			rename: '<path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/>',
			trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
		};

		// onDelete( card ), onRename( card, to ), onCreatePage( key ): the app does the work
		// (open files, canvas), then calls load() again.
		constructor( container, { onOpenTemplate, onOpenPart, onEditInStudio, onDelete, onRename, onCreatePage, parts } ) {
			this.container = container;
			this.onOpenTemplate = onOpenTemplate;
			this.onOpenPart = onOpenPart;
			this.onEditInStudio = onEditInStudio;
			this.onDelete = onDelete;
			this.onRename = onRename;
			this.onCreatePage = onCreatePage;
			this.parts = parts; // PartStore, for header and footer
			this.items = []; // every existing template (for find)
			this.cards = new Map(); // 'tpl:slug' | 'part:name' => card element
			this.active = null;
		}

		find( slug ) {
			return this.items.find( ( item ) => item.slug === slug ) || null;
		}

		async load() {
			this.items = await ds.Api.templates();

			let groups = [];

			try {
				groups = await ds.Api.templateBoard();
			} catch ( error ) {
				// Board not available: fall back to one group with every template.
				groups = [ { key: 'pages', title: 'Templates', archive: null, cards: this.items.map( ( item ) => ( { ...item, label: item.title, exists: true } ) ) } ];
			}

			this.render( groups );
		}

		render( groups ) {
			this.cards.clear();

			const blocks = [];
			const shared = [ 'header', 'footer' ].map( ( name ) => this.parts.find( name ) ).filter( Boolean );

			if ( shared.length ) {
				blocks.push(
					this.group(
						'Header and footer',
						null,
						shared.map( ( part ) => this.partCard( part ) )
					)
				);
			}

			groups.forEach( ( group ) => {
				const box = this.group( group.title, group.archive, group.cards.map( ( card ) => this.templateCard( card, group.key ) ) );

				if ( group.add && group.add.length ) {
					box.querySelector( '.ds-board__head' ).append( this.addMenu( group.add ) );
				}

				blocks.push( box );
			} );

			this.container.replaceChildren( ...blocks );
			this.setActive( this.active );
		}

		group( title, archive, cards ) {
			const box = document.createElement( 'section' );
			const head = document.createElement( 'header' );
			const name = document.createElement( 'span' );
			const grid = document.createElement( 'div' );

			box.className = 'ds-board__group';
			head.className = 'ds-board__head';
			name.className = 'ds-board__title';
			name.textContent = title;
			head.append( name );

			if ( archive === true || archive === false ) {
				const pill = document.createElement( 'span' );

				pill.className = 'ds-pill' + ( archive ? ' is-on' : '' );
				pill.textContent = archive ? 'has archive' : 'no archive';
				head.append( pill );
			}

			grid.className = 'ds-board__cards';
			grid.append( ...cards );
			box.append( head, grid );
			return box;
		}

		static icon( name ) {
			return '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true">' + TemplateList.ICONS[ name ] + '</svg>';
		}

		static iconFor( slug, groupKey ) {
			if ( slug === 'index' || slug === 'front-page' || slug === 'home' ) {
				return 'home';
			}

			if ( slug === 'archive' || slug.startsWith( 'archive-' ) ) {
				return 'archive';
			}

			if ( slug === 'single' || slug.startsWith( 'single-' ) ) {
				return 'single';
			}

			if ( slug === '404' ) {
				return 'missing';
			}

			return groupKey === 'pages' ? 'page' : 'single';
		}

		// The face of a card: icon, label, file name.
		face( icon, label, file ) {
			const fragment = document.createDocumentFragment();
			const pic = document.createElement( 'span' );
			const name = document.createElement( 'span' );
			const path = document.createElement( 'span' );

			pic.className = 'ds-card__icon';
			pic.innerHTML = TemplateList.icon( icon );
			name.className = 'ds-card__label';
			name.textContent = label;
			path.className = 'ds-card__file';
			path.textContent = file.split( '/' ).pop();
			fragment.append( pic, name, path );
			return fragment;
		}

		templateCard( card, groupKey ) {
			if ( ! card.exists ) {
				return this.missingCard( card );
			}

			const box = document.createElement( 'div' );
			const open = document.createElement( 'button' );
			const edit = document.createElement( 'button' );
			const template = this.find( card.slug ) || card;

			box.className = 'ds-card';
			open.type = 'button';
			open.className = 'ds-card__open';
			open.title = 'Show the code of ' + card.file;
			open.append( this.face( TemplateList.iconFor( card.slug, groupKey ), card.label, card.file ) );
			open.addEventListener( 'click', () => this.onOpenTemplate( template ) );

			edit.type = 'button';
			edit.className = 'ds-card__edit';
			edit.textContent = 'Edit with Studio';
			edit.title = 'Open in the canvas and Structure';
			edit.addEventListener( 'click', () => this.onEditInStudio( template ) );

			box.append( open, edit );

			const actions = this.actions( card );

			if ( actions ) {
				box.append( actions );
			}

			this.cards.set( 'tpl:' + card.slug, box );
			return box;
		}

		// Rename / delete icons in the card's corner (only where the server allows them).
		actions( card ) {
			if ( ! card.rename && ! card.delete ) {
				return null;
			}

			const bar = document.createElement( 'div' );
			const iconButton = ( icon, title ) => {
				const button = document.createElement( 'button' );

				button.type = 'button';
				button.className = 'ds-card__action';
				button.title = title;
				button.innerHTML = TemplateList.icon( icon );
				bar.append( button );
				return button;
			};

			bar.className = 'ds-card__actions';

			if ( card.rename && card.page ) {
				// A real page: the template is page-{address}.html, used by the page at /{address}/.
				new ds.NewDialog( iconButton( 'rename', 'Rename' ), {
					title: 'Change page address',
					label: 'Address',
					placeholder: card.page,
					value: card.page,
					submit: 'Rename',
					hint: ( slug ) => 'Template becomes page-' + slug + '.html, used by the page at /' + slug + '/ (made if missing). The /' + card.page + '/ page is left as it is.',
					create: async ( slug ) => {
						if ( slug !== card.page ) {
							await this.onRename( card, 'page-' + slug );
						}
					},
				} );
			} else if ( card.rename ) {
				new ds.NewDialog( iconButton( 'rename', 'Rename' ), {
					title: 'Rename template',
					label: 'Template name',
					placeholder: card.slug,
					value: card.slug,
					submit: 'Rename',
					hint: ( slug ) => 'Renames templates/' + card.slug + '.html to ' + slug + '.html. A page-x template is used by the page whose address is /x/.',
					create: async ( slug ) => {
						if ( slug !== card.slug ) {
							await this.onRename( card, slug );
						}
					},
				} );
			}

			if ( card.delete ) {
				iconButton( 'trash', 'Delete' ).addEventListener( 'click', () => this.onDelete( card ) );
			}

			return bar;
		}

		// The + on Pages: the real pages not made yet (About, Contact, Privacy policy, Terms).
		addMenu( pages ) {
			const wrap = document.createElement( 'div' );
			const button = document.createElement( 'button' );
			const menu = document.createElement( 'div' );

			wrap.className = 'ds-board__add';
			button.type = 'button';
			button.className = 'ds-iconbtn';
			button.title = 'Add a page';
			button.innerHTML = TemplateList.icon( 'plus' );
			menu.className = 'ds-board__menu';
			menu.hidden = true;

			pages.forEach( ( page ) => {
				const item = document.createElement( 'button' );

				item.type = 'button';
				item.className = 'ds-item';
				item.textContent = page.title;
				item.addEventListener( 'click', async () => {
					menu.hidden = true;
					await this.onCreatePage( page.key );
				} );
				menu.append( item );
			} );

			const outside = ( event ) => {
				if ( ! wrap.contains( event.target ) ) {
					menu.hidden = true;
					document.removeEventListener( 'pointerdown', outside );
				}
			};

			button.addEventListener( 'click', () => {
				menu.hidden = ! menu.hidden;

				if ( ! menu.hidden ) {
					document.addEventListener( 'pointerdown', outside );
				}
			} );

			wrap.append( button, menu );
			return wrap;
		}

		missingCard( card ) {
			const box = document.createElement( 'button' );

			box.type = 'button';
			box.className = 'ds-card is-missing';
			box.title = 'Double-click to create ' + card.file;
			box.append( this.face( 'plus', 'Create ' + card.label.toLowerCase(), card.file ) );

			// Double-click (or Enter) creates; a single click does nothing, so a stray click makes no file.
			const create = async () => {
				if ( box.disabled ) {
					return;
				}

				box.disabled = true;

				try {
					const template = await ds.Api.createTemplate( card.slug );
					await this.load();
					this.onOpenTemplate( template );
				} catch ( error ) {
					box.disabled = false;
					window.alert( error.message || 'Could not create the template.' );
				}
			};

			box.addEventListener( 'dblclick', create );
			box.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					event.preventDefault();
					create();
				}
			} );
			return box;
		}

		partCard( part ) {
			const box = document.createElement( 'div' );
			const open = document.createElement( 'button' );
			const label = part.name.charAt( 0 ).toUpperCase() + part.name.slice( 1 );

			box.className = 'ds-card';
			open.type = 'button';
			open.className = 'ds-card__open';
			open.title = 'Show the code of ' + part.name;
			open.append( this.face( 'part', label, part.files.html || part.name + '.html' ) );
			open.addEventListener( 'click', () => this.onOpenPart( part ) );
			box.append( open );
			this.cards.set( 'part:' + part.name, box );
			return box;
		}

		// key: 'part:header' or 'tpl:index'
		setActive( key ) {
			this.active = key;
			this.cards.forEach( ( card, k ) => card.classList.toggle( 'is-active', k === key ) );
		}
	}

	ds.TemplateList = TemplateList;
} )( window.DeskStudio );
