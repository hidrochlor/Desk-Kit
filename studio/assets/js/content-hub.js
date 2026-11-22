( function ( ds ) {
	'use strict';

	const el = ( ...args ) => ds.FieldEditor.el( ...args );
	const row = ( ...args ) => ds.FieldEditor.row( ...args );

	// The Content hub (full-screen view): the site's content types (post types), their fields,
	// and their items. Types and fields are saved into the Runtime plugin's schema files (they
	// deploy); items are posts in this WordPress.
	// - Content tab: types on the left (+ makes one). Right: the selected type's items in a table
	//   (+ New item, edit, duplicate, delete); editing opens a panel with the title, status and all
	//   of the type's fields. "Settings" shows the type's own settings instead.
	// - Fields tab: pick a type, its fields on the left (+ adds one), the field cards on the right.
	// - Media tab: every image, its weight before and after WebP, where it is used (MediaHub).
	class ContentHub {
		static ICONS = [
			[ 'dashicons-admin-post', 'Pin' ],
			[ 'dashicons-portfolio', 'Portfolio' ],
			[ 'dashicons-location', 'Location' ],
			[ 'dashicons-food', 'Food' ],
			[ 'dashicons-groups', 'People' ],
			[ 'dashicons-businessperson', 'Person' ],
			[ 'dashicons-car', 'Car' ],
			[ 'dashicons-calendar-alt', 'Calendar' ],
			[ 'dashicons-star-filled', 'Star' ],
			[ 'dashicons-testimonial', 'Quote' ],
			[ 'dashicons-book', 'Book' ],
			[ 'dashicons-products', 'Product' ],
			[ 'dashicons-format-gallery', 'Gallery' ],
			[ 'dashicons-video-alt3', 'Video' ],
			[ 'dashicons-megaphone', 'Announcement' ],
		];

		static SUPPORTS = [
			[ 'title', 'Title' ],
			[ 'editor', 'Content (Gutenberg)' ],
			[ 'thumbnail', 'Featured image' ],
			[ 'excerpt', 'Excerpt' ],
			[ 'revisions', 'Revisions' ],
			[ 'author', 'Author' ],
			[ 'page-attributes', 'Order' ],
		];

		static ACTION_ICONS = {
			edit: '<path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/>',
			copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
			trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
		};

		// onChanged(): types or templates changed (the Templates canvas reloads).
		// onFiles( paths ): theme files changed on disk (an image rename updated them).
		constructor( nav, main, { onChanged, onFiles } ) {
			this.nav = nav;
			this.main = main;
			this.onChanged = onChanged;
			this.types = [];
			this.tab = 'content';
			this.current = null; // slug of the selected type
			this.dirty = false; // unsaved field changes (Fields tab)
			this.fields = null; // FieldEditor of the open type
			this.showSettings = false;
			this.editing = null; // the item open in the panel: its id, or 'new'
			this.autoOpen = true; // open the first item when none is open (off after closing one)
			this.editor = null; // ItemEditor
			this.items = [];
			this.media = new ds.MediaHub( { onFiles } );
		}

		find( slug ) {
			return this.types.find( ( type ) => type.slug === slug ) || null;
		}

		async load() {
			try {
				this.types = await ds.Api.contentTypes();
			} catch ( error ) {
				this.main.replaceChildren( el( 'p', 'ds-note', error.message || 'Could not load content types.' ) );
				return;
			}

			// Opening the view on Media: no image selected, and the list read again, so "Used on" is
			// current (an image swapped on the page since must not stay locked as used).
			if ( this.tab === 'media' ) {
				if ( ! this.media.choosing ) {
					this.media.reset();
				}

				try {
					await this.media.load();
				} catch ( error ) {
					// The list on show stays.
				}
			}

			if ( ! this.find( this.current ) ) {
				this.current = this.types.length ? this.types[ 0 ].slug : null;
				this.dirty = false;
				this.editing = null;
			}

			this.render();
		}

		// Leaving unsaved changes (fields, or the open item) asks first.
		leave() {
			const unsaved = this.dirty || ( this.editor && this.editor.dirty );

			if ( ! unsaved || window.confirm( 'Discard the unsaved changes?' ) ) {
				this.dirty = false;

				if ( this.editor ) {
					this.editor.dirty = false;
				}

				return true;
			}

			return false;
		}

		// The Selected panel's "Choose image": Media in picking mode. Resolves to
		// { id, url, alt }, or null when cancelled (Cancel, or the view closed).
		chooseImage() {
			return new Promise( ( resolve ) => {
				if ( this.tab !== 'media' && ! this.leave() ) {
					resolve( null );
					return;
				}

				this.media.cancelChoosing();
				this.media.reset();
				this.tab = 'media';
				this.editing = null;
				this.media.choose( { onUse: resolve, onCancel: () => resolve( null ) } );
				this.media
					.load()
					.then( () => this.render() )
					.catch( ( error ) => this.main.replaceChildren( el( 'p', 'ds-note', error.message || 'Could not load the images.' ) ) );
			} );
		}

		cancelChoosing() {
			this.media.cancelChoosing();
		}

		select( slug ) {
			if ( slug !== this.current && this.leave() ) {
				this.current = slug;
				this.showSettings = false;
				this.editing = null;
				this.render();
			}
		}

		setTab( tab ) {
			if ( tab !== this.tab && this.leave() ) {
				this.tab = tab;
				this.editing = null;
				this.render();

				if ( tab === 'media' ) {
					this.media.reset();
					this.media.load().then( () => this.render() ).catch( ( error ) => this.main.replaceChildren( el( 'p', 'ds-note', error.message || 'Could not load the images.' ) ) );
				}
			}
		}

		render() {
			this.renderNav();

			if ( this.tab === 'media' ) {
				this.media.render( this.main, () => this.render() );
			} else if ( this.tab === 'fields' ) {
				this.renderFields();
			} else {
				this.renderContent();
			}
		}

		// ---- Left side ----

		renderNav() {
			const tabs = el( 'div', 'ds-hub__tabs' );

			[ [ 'content', 'Content' ], [ 'fields', 'Fields' ], [ 'media', 'Media' ] ].forEach( ( [ id, label ] ) => {
				const button = el( 'button', 'ds-hub__tab' + ( this.tab === id ? ' is-active' : '' ), label );

				button.type = 'button';
				button.addEventListener( 'click', () => this.setTab( id ) );
				tabs.append( button );
			} );

			const parts = [ tabs ];

			if ( this.tab === 'media' ) {
				parts.push( ...( this.media.loaded ? this.media.navNodes( () => this.render() ) : [] ) );
			} else if ( this.tab === 'content' ) {
				const head = this.navHead( 'Content types', 'New content type' );

				new ds.NewDialog( head.querySelector( 'button' ), {
					title: 'New content type',
					label: 'Name (plural)',
					placeholder: 'Locations',
					submit: 'Create',
					hint: ( name ) => 'Address /' + ContentHub.slugOf( name ) + '/. Makes its single template; switch on an archive in Settings.',
					create: ( name ) => this.createType( name ),
				} );

				parts.push( head );

				if ( ! this.types.length ) {
					parts.push( el( 'p', 'ds-note', 'None yet.' ) );
				}

				this.types.forEach( ( type ) => {
					const item = el( 'button', 'ds-item ds-hub__type' + ( type.slug === this.current ? ' is-active' : '' ) );

					item.type = 'button';
					item.append( el( 'span', 'dashicons ' + type.icon ), document.createTextNode( type.plural ) );
					item.addEventListener( 'click', () => this.select( type.slug ) );
					parts.push( item );
				} );
			} else {
				if ( this.types.length ) {
					const picker = new ds.Dropdown( {
						className: 'ds-hub__picker',
						options: this.types.map( ( type ) => ( { value: type.slug, label: type.plural, icon: '<span class="dashicons ' + type.icon + '"></span>' } ) ),
						value: this.current,
						onChange: ( value ) => {
							this.select( value );
							picker.set( this.current );
						},
					} );

					parts.push( picker.el );
				}

				const head = this.navHead( 'Fields', 'Add a field' );

				head.querySelector( 'button' ).addEventListener( 'click', () => this.fields && this.fields.add() );
				head.querySelector( 'button' ).disabled = ! this.current;
				parts.push( head );
				parts.push( ( this.fieldList = el( 'div', 'ds-hub__fieldlist' ) ) );
			}

			this.nav.replaceChildren( ...parts );
		}

		navHead( title, buttonTitle ) {
			const head = el( 'div', 'ds-view__navhead' );
			const button = el( 'button', 'ds-iconbtn ds-hub__add' );

			button.type = 'button';
			button.title = buttonTitle;
			button.innerHTML = '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
			head.append( el( 'span', '', title ), button );
			return head;
		}

		// The field names on the left (Fields tab); a click scrolls to the card.
		renderFieldList() {
			if ( ! this.fieldList || ! this.fields ) {
				return;
			}

			this.fieldList.replaceChildren(
				...this.fields.fields.map( ( field, index ) => {
					const item = el( 'button', 'ds-item ds-hub__field' );

					item.type = 'button';
					item.append( el( 'span', 'ds-hub__fieldmark', ds.FieldEditor.mark( field.type ) ), document.createTextNode( field.label || field.key ) );
					item.addEventListener( 'click', () => this.fields.scrollTo( index ) );
					return item;
				} )
			);
		}

		// "Team members" -> "team-members" (post type addresses: at most 20 characters).
		static slugOf( name ) {
			const slug = String( name ).toLowerCase().normalize( 'NFD' ).replace( /[̀-ͯ]/g, '' ).replace( /[^a-z0-9]+/g, '-' ).replace( /^-+|-+$/g, '' );
			return ( /^[a-z]/.test( slug ) ? slug : 't-' + slug ).slice( 0, 20 ).replace( /-+$/, '' );
		}

		// "Locations" -> "Location", "Stories" -> "Story". Editable afterwards.
		static singularOf( plural ) {
			const name = String( plural ).trim();

			if ( /ies$/i.test( name ) ) {
				return name.slice( 0, -3 ) + 'y';
			}

			if ( /(ss|us)$/i.test( name ) || ! /s$/i.test( name ) ) {
				return name;
			}

			return name.slice( 0, -1 );
		}

		async createType( plural ) {
			const type = await ds.Api.saveContentType( {
				new: true,
				slug: ContentHub.slugOf( plural ),
				plural,
				singular: ContentHub.singularOf( plural ),
				has_archive: false,
				supports: [ 'title', 'editor', 'thumbnail', 'excerpt' ],
				icon: 'dashicons-admin-post',
			} );

			this.current = type.slug;
			this.tab = 'content';
			this.showSettings = false;
			this.editing = null;
			this.autoOpen = true;
			await this.load();
			this.onChanged();
		}

		// ---- Content tab ----

		renderContent() {
			const type = this.find( this.current );

			this.editor = null;

			if ( ! type ) {
				this.main.replaceChildren(
					el( 'div', 'ds-hub__empty', 'No content types yet. Press + on the left to make one, for example Locations, Team or Menu. Then design its fields in the Fields tab and fill in its items here.' )
				);
				return;
			}

			const head = el( 'header', 'ds-hub__head ds-hub__head--wide' );
			const title = el( 'div', 'ds-hub__title' );
			const settings = el( 'button', 'ds-btn' + ( this.showSettings ? ' is-active' : '' ), this.showSettings ? '← Items' : 'Settings' );

			title.append( el( 'span', 'dashicons ' + type.icon ), el( 'span', '', type.plural ), el( 'span', 'ds-hub__slug', '/' + type.slug + '/' ) );
			settings.type = 'button';
			settings.addEventListener( 'click', () => {
				if ( this.leave() ) {
					this.showSettings = ! this.showSettings;
					this.editing = null;
					this.renderContent();
				}
			} );
			head.append( title, settings );

			if ( this.showSettings ) {
				this.main.replaceChildren( head, this.settingsCard( type ) );
				return;
			}

			const add = el( 'button', 'ds-btn ds-btn--primary', '+ New ' + type.singular.toLowerCase() );

			add.type = 'button';
			add.addEventListener( 'click', () => this.edit( type, 'new' ) );
			head.append( add );

			// The list and the details side by side, always: the details panel shows the open item,
			// or the outline of one (its fields, empty) when none is open.
			const split = el( 'div', 'ds-hub__split has-editor' );
			const list = el( 'section', 'ds-hub__card ds-hub__list', 'Loading…' );
			const panel = el( 'aside', 'ds-itemed' );

			split.append( list, panel );
			this.main.replaceChildren( head, split );
			this.panel = panel;
			this.loadItems( type, list );

			if ( this.editing === 'new' ) {
				this.openEditor( type, {}, panel );
			} else if ( this.editing ) {
				this.loadItem( type, this.editing, panel );
			} else {
				this.outline( type, panel );
			}
		}

		loadItem( type, id, panel ) {
			panel.replaceChildren( el( 'p', 'ds-note', 'Loading…' ) );
			ds.Api.contentItem( id )
				.then( ( item ) => {
					if ( this.editing === id && panel.isConnected ) {
						this.openEditor( type, item, panel );
					}
				} )
				.catch( ( error ) => panel.replaceChildren( el( 'p', 'ds-note', error.message || 'Could not load the item.' ) ) );
		}

		// The details panel with nothing open: the item's fields as an empty outline.
		outline( type, panel ) {
			const head = el( 'header', 'ds-itemed__head' );
			const body = el( 'div', 'ds-itemed__body ds-itemed__body--outline' );
			const ghost = ( label, hint = '' ) => {
				const box = el( 'div', 'ds-itemed__ghost' );
				return ds.FieldEditor.row( label, hint, box );
			};

			head.append( el( 'span', 'ds-itemed__title', type.singular + ' details' ) );
			body.append(
				el( 'p', 'ds-note', this.items && this.items.length ? 'Pick a ' + type.singular.toLowerCase() + ' on the left to edit it.' : 'Press "+ New ' + type.singular.toLowerCase() + '" to add the first one. These are its details:' ),
				ghost( 'Title' ),
				ghost( 'Status', 'Only published items show on the site.' ),
				...type.fields.map( ( field ) => ghost( field.label, field.help || '' ) )
			);
			panel.replaceChildren( head, body );
		}

		edit( type, id ) {
			if ( id === this.editing || ! this.leave() ) {
				return;
			}

			this.editing = id;
			this.renderContent();
		}

		openEditor( type, item, panel ) {
			this.editor = new ds.ItemEditor( panel, type, item, {
				onSaved: ( saved ) => {
					this.editing = saved.id;
					this.loadItems( type, this.main.querySelector( '.ds-hub__list' ) );
				},
				onClose: () => {
					if ( this.leave() ) {
						this.editing = null;
						this.autoOpen = false; // closed on purpose: show the outline, not the first item again
						this.renderContent();
					}
				},
			} );
		}

		async loadItems( type, list ) {
			let data;

			try {
				data = await ds.Api.contentItems( type.slug );
			} catch ( error ) {
				list.textContent = error.message || 'Could not load the items.';
				return;
			}

			if ( type.slug !== this.current || ! list.isConnected ) {
				return;
			}

			this.items = data.items;

			if ( ! data.items.length ) {
				list.replaceChildren( el( 'p', 'ds-hub__none', 'No ' + type.plural.toLowerCase() + ' yet. Press "+ New ' + type.singular.toLowerCase() + '" to add the first one.' ) );
				return;
			}

			// Nothing open yet: open the first item, so its details show without a click.
			if ( ! this.editing && this.autoOpen && this.panel && this.panel.isConnected ) {
				this.editing = data.items[ 0 ].id;
				this.loadItem( type, this.editing, this.panel );
			}

			const table = el( 'table', 'ds-hub__table' );
			const header = el( 'tr' );

			[ 'Title', 'Last updated', '' ].forEach( ( label ) => header.append( el( 'th', '', label ) ) );
			table.append( header );

			data.items.forEach( ( item ) => {
				const tr = el( 'tr', 'ds-hub__row' + ( item.id === this.editing ? ' is-active' : '' ) );
				const name = el( 'td' );
				const actions = el( 'td', 'ds-hub__actions' );

				name.append( el( 'span', 'ds-hub__itemtitle', item.title ) );

				if ( item.status !== 'publish' ) {
					name.append( el( 'span', 'ds-pill', item.status ) );
				}

				actions.append(
					this.action( 'edit', 'Edit', () => this.edit( type, item.id ) ),
					this.action( 'copy', 'Duplicate', () => this.duplicate( type, item ) ),
					this.action( 'trash', 'Delete', () => this.remove( type, item ) )
				);

				tr.addEventListener( 'click', ( event ) => {
					if ( ! event.target.closest( 'button' ) ) {
						this.edit( type, item.id );
					}
				} );
				tr.append( name, el( 'td', 'ds-hub__muted', item.modified ), actions );
				table.append( tr );
			} );

			list.replaceChildren( table );
		}

		action( icon, title, onClick ) {
			const button = el( 'button', 'ds-card__action' );

			button.type = 'button';
			button.title = title;
			button.innerHTML = '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true">' + ContentHub.ACTION_ICONS[ icon ] + '</svg>';
			button.addEventListener( 'click', onClick );
			return button;
		}

		async duplicate( type, item ) {
			if ( ! this.leave() ) {
				return;
			}

			try {
				const copy = await ds.Api.duplicateContentItem( item.id );
				this.editing = copy.id;
				this.renderContent();
			} catch ( error ) {
				window.alert( error.message || 'Could not duplicate it.' );
			}
		}

		async remove( type, item ) {
			if ( ! window.confirm( 'Move "' + item.title + '" to the bin? It can be restored from WordPress > ' + type.plural + ' > Bin.' ) ) {
				return;
			}

			try {
				await ds.Api.deleteContentItem( item.id );
			} catch ( error ) {
				window.alert( error.message || 'Could not delete it.' );
				return;
			}

			if ( this.editing === item.id ) {
				this.editing = null;
				this.renderContent();
			} else {
				this.loadItems( type, this.main.querySelector( '.ds-hub__list' ) );
			}
		}

		// The type's own settings (names, archive, editor, icon), with Save and Delete.
		settingsCard( type ) {
			const form = { ...type, supports: [ ...type.supports ] };
			const card = el( 'section', 'ds-hub__card' );

			const text = ( prop ) => {
				const input = el( 'input' );

				input.type = 'text';
				input.value = form[ prop ];
				input.addEventListener( 'input', () => {
					form[ prop ] = input.value;
				} );
				return input;
			};

			const archive = el( 'input' );

			archive.type = 'checkbox';
			archive.checked = form.has_archive;
			archive.addEventListener( 'change', () => {
				form.has_archive = archive.checked;
			} );

			const supports = el( 'div', 'ds-hub__checks' );

			ContentHub.SUPPORTS.forEach( ( [ id, label ] ) => {
				const wrap = el( 'label', 'ds-hub__check' );
				const box = el( 'input' );

				box.type = 'checkbox';
				box.checked = form.supports.includes( id );
				box.addEventListener( 'change', () => {
					form.supports = box.checked ? [ ...form.supports, id ] : form.supports.filter( ( s ) => s !== id );
				} );
				wrap.append( box, document.createTextNode( label ) );
				supports.append( wrap );
			} );

			const icon = new ds.Dropdown( {
				options: ContentHub.ICONS.map( ( [ id, label ] ) => ( { value: id, label, icon: '<span class="dashicons ' + id + '"></span>' } ) ),
				value: form.icon,
				onChange: ( value ) => {
					form.icon = value;
				},
			} );

			const slug = el( 'input' );

			slug.type = 'text';
			slug.value = type.slug;
			slug.disabled = true;

			const top = el( 'header', 'ds-hub__cardtop' );
			const status = el( 'span', 'ds-hub__status' );
			const remove = el( 'button', 'ds-btn', 'Delete type' );
			const save = el( 'button', 'ds-btn ds-btn--primary', 'Save' );

			remove.type = 'button';
			save.type = 'button';
			remove.addEventListener( 'click', () => this.deleteType( type ) );
			save.addEventListener( 'click', async () => {
				save.disabled = true;
				status.textContent = 'Saving…';
				status.classList.remove( 'is-error' );

				try {
					await ds.Api.saveContentType( form );
					await this.load();
					this.onChanged();
				} catch ( error ) {
					save.disabled = false;
					status.textContent = error.message || 'Could not save.';
					status.classList.add( 'is-error' );
				}
			} );
			top.append( el( 'h3', 'ds-hub__cardtitle', 'Settings' ), status, remove, save );

			card.append(
				top,
				row( 'Plural name', 'Used in menus and lists (Locations).', text( 'plural' ) ),
				row( 'Singular name', 'One item (Location).', text( 'singular' ) ),
				row( 'Address', 'Fixed once made: its posts are stored under it.', slug ),
				row( 'Has archive', 'A page listing all items at /' + type.slug + '/ (makes the Archive template).', archive ),
				row( 'Editor has', 'What WordPress shows when writing an item. Custom fields are always on.', supports ),
				row( 'Icon', 'In the WordPress admin menu.', icon.el )
			);

			return card;
		}

		async deleteType( type ) {
			if ( ! window.confirm( 'Delete the content type "' + type.plural + '" and its fields? Its posts stay in the database (hidden until a type with the address /' + type.slug + '/ exists again).' ) ) {
				return;
			}

			const templates = window.confirm( 'Also delete its templates (single-' + type.slug + '.html, archive-' + type.slug + '.html)?\n\nOK = delete them, Cancel = keep them.' );

			try {
				await ds.Api.deleteContentType( type.slug, templates );
			} catch ( error ) {
				window.alert( error.message || 'Could not delete it.' );
				return;
			}

			this.current = null;
			this.showSettings = false;
			await this.load();
			this.onChanged();
		}

		// ---- Fields tab ----

		renderFields() {
			const type = this.find( this.current );

			if ( ! type ) {
				this.fields = null;
				this.main.replaceChildren( el( 'div', 'ds-hub__empty', 'Make a content type first (Content tab, +). Then design its fields here.' ) );
				return;
			}

			const head = el( 'header', 'ds-hub__head ds-hub__head--sticky' );
			const title = el( 'div', 'ds-hub__title' );
			const status = el( 'span', 'ds-hub__status' );
			const save = el( 'button', 'ds-btn ds-btn--primary', 'Save fields' );
			const cards = el( 'div', 'ds-hub__fields' );

			title.append( el( 'span', 'dashicons ' + type.icon ), el( 'span', '', type.plural + ': fields' ) );
			save.type = 'button';
			head.append( title, status, save );

			this.fields = new ds.FieldEditor( cards, () => {
				this.dirty = true;
				status.textContent = 'Unsaved changes';
				status.classList.remove( 'is-error' );
				this.renderFieldList();
			} );
			this.fields.set( type.fields );
			this.renderFieldList();

			save.addEventListener( 'click', async () => {
				save.disabled = true;
				status.textContent = 'Saving…';
				status.classList.remove( 'is-error' );

				try {
					await ds.Api.saveFields( type.slug, this.fields.get() );
					this.dirty = false;
					await this.load();
				} catch ( error ) {
					save.disabled = false;
					status.textContent = error.message || 'Could not save.';
					status.classList.add( 'is-error' );
				}
			} );

			this.main.replaceChildren( head, cards );
		}
	}

	ds.ContentHub = ContentHub;
} )( window.DeskStudio );
