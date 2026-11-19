( function ( ds ) {
	'use strict';

	const el = ( ...args ) => ds.FieldEditor.el( ...args );
	const row = ( ...args ) => ds.FieldEditor.row( ...args );

	// The Content hub (full-screen view): design the site's content types (post types) and their
	// fields. Saved into the Runtime plugin's schema files, so they deploy.
	// - Content tab: the types on the left (+ for a new one); on the right the selected type's
	//   settings and its items as written in WordPress (edit links open Gutenberg).
	// - Fields tab: pick a type, its fields on the left (+ adds one), the field cards on the right.
	// Posts themselves are written in Gutenberg, not here.
	class ContentHub {
		static ICONS = [
			[ 'dashicons-admin-post', 'Pin' ],
			[ 'dashicons-portfolio', 'Portfolio' ],
			[ 'dashicons-location', 'Location' ],
			[ 'dashicons-food', 'Food' ],
			[ 'dashicons-groups', 'People' ],
			[ 'dashicons-businessperson', 'Person' ],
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

		// onChanged(): types or templates changed (the Templates canvas reloads).
		constructor( nav, main, { onChanged } ) {
			this.nav = nav;
			this.main = main;
			this.onChanged = onChanged;
			this.types = [];
			this.tab = 'content';
			this.current = null; // slug
			this.dirty = false; // unsaved field changes
			this.fields = null; // FieldEditor of the open type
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

			if ( ! this.find( this.current ) ) {
				this.current = this.types.length ? this.types[ 0 ].slug : null;
				this.dirty = false;
			}

			this.render();
		}

		// Leaving unsaved field changes asks first.
		leave() {
			if ( ! this.dirty || window.confirm( 'Discard the unsaved field changes?' ) ) {
				this.dirty = false;
				return true;
			}

			return false;
		}

		select( slug ) {
			if ( slug !== this.current && this.leave() ) {
				this.current = slug;
				this.render();
			}
		}

		setTab( tab ) {
			if ( tab !== this.tab && this.leave() ) {
				this.tab = tab;
				this.render();
			}
		}

		render() {
			this.renderNav();

			if ( this.tab === 'fields' ) {
				this.renderFields();
			} else {
				this.renderContent();
			}
		}

		// ---- Left side ----

		renderNav() {
			const tabs = el( 'div', 'ds-seg ds-hub__tabs' );

			[ [ 'content', 'Content' ], [ 'fields', 'Fields' ] ].forEach( ( [ id, label ] ) => {
				const button = el( 'button', 'ds-hub__tab' + ( this.tab === id ? ' is-active' : '' ), label );

				button.type = 'button';
				button.addEventListener( 'click', () => this.setTab( id ) );
				tabs.append( button );
			} );

			const parts = [ tabs ];

			if ( this.tab === 'content' ) {
				const head = this.navHead( 'Content types', 'New content type' );

				new ds.NewDialog( head.querySelector( 'button' ), {
					title: 'New content type',
					label: 'Name (plural)',
					placeholder: 'Locations',
					submit: 'Create',
					hint: ( name ) => 'Address /' + ContentHub.slugOf( name ) + '/. Makes its single and archive templates.',
					create: ( name ) => this.createType( name ),
				} );

				parts.push( head );

				if ( ! this.types.length ) {
					parts.push( el( 'p', 'ds-note', 'None yet.' ) );
				}

				this.types.forEach( ( type ) => {
					const item = el( 'button', 'ds-item' + ( type.slug === this.current ? ' is-active' : '' ), type.plural );

					item.type = 'button';
					item.addEventListener( 'click', () => this.select( type.slug ) );
					parts.push( item );
				} );
			} else {
				if ( this.types.length ) {
					const picker = el( 'select', 'ds-hub__picker' );

					this.types.forEach( ( type ) => {
						const option = el( 'option', '', type.plural );

						option.value = type.slug;
						option.selected = type.slug === this.current;
						picker.append( option );
					} );
					picker.addEventListener( 'change', () => {
						this.select( picker.value );
						picker.value = this.current;
					} );
					parts.push( picker );
				}

				const head = this.navHead( 'Fields', 'Add a field' );

				head.querySelector( 'button' ).addEventListener( 'click', () => this.fields && this.fields.add() );
				head.querySelector( 'button' ).disabled = ! this.current;
				parts.push( head );
				parts.push( this.fieldList = el( 'div', 'ds-hub__fieldlist' ) );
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
				has_archive: true,
				supports: [ 'title', 'editor', 'thumbnail', 'excerpt' ],
				icon: 'dashicons-admin-post',
			} );

			this.current = type.slug;
			this.tab = 'content';
			await this.load();
			this.onChanged();
		}

		// ---- Content tab ----

		renderContent() {
			const type = this.find( this.current );

			if ( ! type ) {
				this.main.replaceChildren(
					el( 'div', 'ds-hub__empty', 'No content types yet. Press + on the left to make one, for example Locations, Team or Menu. Each gets its own templates on the Templates canvas, and fields you design in the Fields tab.' )
				);
				return;
			}

			const form = { ...type, supports: [ ...type.supports ] };
			const head = el( 'header', 'ds-hub__head' );
			const title = el( 'div', 'ds-hub__title' );
			const save = el( 'button', 'ds-btn ds-btn--primary', 'Save' );
			const remove = el( 'button', 'ds-btn', 'Delete' );
			const status = el( 'span', 'ds-hub__status' );

			title.append( el( 'span', 'dashicons ' + type.icon ), el( 'span', '', type.plural ), el( 'span', 'ds-hub__slug', '/' + type.slug + '/' ) );
			save.type = 'button';
			remove.type = 'button';
			head.append( title, status, remove, save );

			// Settings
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

			const icon = el( 'select' );

			ContentHub.ICONS.forEach( ( [ id, label ] ) => {
				const option = el( 'option', '', label );

				option.value = id;
				option.selected = id === form.icon;
				icon.append( option );
			} );
			icon.addEventListener( 'change', () => {
				form.icon = icon.value;
			} );

			const slug = el( 'input' );

			slug.type = 'text';
			slug.value = type.slug;
			slug.disabled = true;

			const settings = el( 'section', 'ds-hub__card' );

			settings.append(
				el( 'h3', 'ds-hub__cardtitle', 'Settings' ),
				row( 'Plural name', 'Used in menus and lists (Locations).', text( 'plural' ) ),
				row( 'Singular name', 'One item (Location).', text( 'singular' ) ),
				row( 'Address', 'Fixed once made: its posts are stored under it.', slug ),
				row( 'Has archive', 'A page listing all items at /' + type.slug + '/ (uses the Archive template).', archive ),
				row( 'Editor has', 'What editors see when writing an item. Custom fields are always on.', supports ),
				row( 'Icon', 'In the WordPress admin menu.', icon )
			);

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

			remove.addEventListener( 'click', () => this.deleteType( type ) );

			// Items written in WordPress
			const items = el( 'section', 'ds-hub__card' );
			const itemsHead = el( 'div', 'ds-hub__cardhead' );
			const list = el( 'div', 'ds-hub__items', 'Loading…' );

			itemsHead.append( el( 'h3', 'ds-hub__cardtitle', 'Items' ) );
			items.append( itemsHead, el( 'p', 'ds-note ds-hub__itemsnote', 'Items are written in WordPress with Gutenberg. Links open in a new tab.' ), list );

			this.main.replaceChildren( head, settings, items );
			this.loadItems( type.slug, list, itemsHead );
		}

		async loadItems( slug, list, head ) {
			let data;

			try {
				data = await ds.Api.contentItems( slug );
			} catch ( error ) {
				list.textContent = error.message || 'Could not load the items.';
				return;
			}

			if ( slug !== this.current ) {
				return;
			}

			const add = el( 'a', 'ds-btn', '+ New item ↗' );

			add.href = data.new;
			add.target = '_blank';
			add.rel = 'noopener';
			head.append( add );

			if ( ! data.items.length ) {
				list.textContent = 'No items yet. (A type made just now is ready after the next page load.)';
				return;
			}

			const table = el( 'table', 'ds-hub__table' );
			const header = el( 'tr' );

			[ 'Title', 'Status', 'Last updated', '' ].forEach( ( label ) => header.append( el( 'th', '', label ) ) );
			table.append( header );

			data.items.forEach( ( item ) => {
				const tr = el( 'tr' );
				const actions = el( 'td', 'ds-hub__actions' );
				const edit = el( 'a', '', 'Edit ↗' );
				const view = el( 'a', '', 'View ↗' );

				edit.href = item.edit;
				view.href = item.view;
				[ edit, view ].forEach( ( link ) => {
					link.target = '_blank';
					link.rel = 'noopener';
				} );
				actions.append( edit, view );
				tr.append( el( 'td', '', item.title ), el( 'td', 'ds-hub__muted', item.status ), el( 'td', 'ds-hub__muted', item.modified ), actions );
				table.append( tr );
			} );

			list.replaceChildren( table );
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

			const head = el( 'header', 'ds-hub__head' );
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
