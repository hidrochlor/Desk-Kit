( function ( ds ) {
	'use strict';

	const el = ( ...args ) => ds.FieldEditor.el( ...args );
	const row = ( ...args ) => ds.FieldEditor.row( ...args );

	// Content hub > Content: the panel on the right that fills in one item (one car, one location):
	// title, status and every field of its type, each with an input for its field type.
	// The page body itself is written in Gutenberg ("Open in Gutenberg").
	class ItemEditor {
		static STATUSES = [
			[ 'draft', 'Draft' ],
			[ 'publish', 'Published' ],
			[ 'pending', 'Pending review' ],
			[ 'private', 'Private' ],
		];

		// type: the content type (with fields). item: { id?, title, status, meta, edit, view }.
		// onSaved( item ), onClose().
		constructor( container, type, item, { onSaved, onClose } ) {
			this.container = container;
			this.type = type;
			this.item = { title: '', status: 'draft', meta: {}, ...item, meta: { ...( item.meta || {} ) } };
			this.onSaved = onSaved;
			this.onClose = onClose;
			this.dirty = false;
			this.render();
		}

		changed() {
			this.dirty = true;
			this.status.textContent = 'Unsaved changes';
			this.status.classList.remove( 'is-error' );
		}

		render() {
			const item = this.item;
			const head = el( 'header', 'ds-itemed__head' );
			const title = el( 'span', 'ds-itemed__title', item.id ? item.title || '(no title)' : 'New ' + this.type.singular.toLowerCase() );
			const close = el( 'button', 'ds-iconbtn', '×' );
			const save = el( 'button', 'ds-btn ds-btn--primary', 'Save' );
			const body = el( 'div', 'ds-itemed__body' );

			this.status = el( 'span', 'ds-hub__status' );
			close.type = 'button';
			close.title = 'Close';
			close.addEventListener( 'click', () => this.onClose() );
			save.type = 'button';
			save.addEventListener( 'click', () => this.save( save ) );
			const actions = el( 'div', 'ds-itemed__actions' );

			// Save sits at the top, next to the title: always in reach, however long the item is.
			actions.append( this.status, save, close );
			head.append( title, actions );

			const name = el( 'input' );

			name.type = 'text';
			name.value = item.title;
			name.placeholder = this.type.singular + ' title';
			name.addEventListener( 'input', () => {
				item.title = name.value;
				this.changed();
			} );

			const status = new ds.Dropdown( {
				options: ItemEditor.STATUSES,
				value: item.status,
				onChange: ( value ) => {
					item.status = value;
					this.changed();
				},
			} );

			body.append( row( 'Title', '', name ), row( 'Status', 'Only published items show on the site.', status.el ) );

			if ( ! this.type.fields.length ) {
				body.append( el( 'p', 'ds-note', this.type.plural + ' have no fields yet. Add them in the Fields tab.' ) );
			}

			this.type.fields.forEach( ( field ) => {
				body.append( row( field.label, field.help || '', this.input( field ), field.required ) );
			} );

			if ( item.edit ) {
				const links = el( 'div', 'ds-itemed__links' );
				const edit = el( 'a', '', 'Open in Gutenberg ↗' );
				const view = el( 'a', '', 'View ↗' );

				edit.href = item.edit;
				view.href = item.view;
				[ edit, view ].forEach( ( link ) => {
					link.target = '_blank';
					link.rel = 'noopener';
				} );
				links.append( edit, view );
				body.append( links );
			}

			this.container.replaceChildren( head, body );
			name.focus();
		}

		// The input for one field, by its type. Values go into item.meta[ key ].
		input( field ) {
			const meta = this.item.meta;
			const key = field.key;
			const value = meta[ key ] === undefined ? field.default : meta[ key ];
			const set = ( v ) => {
				meta[ key ] = v;
				this.changed();
			};

			if ( field.type === 'toggle' ) {
				const box = el( 'input' );

				box.type = 'checkbox';
				box.checked = Boolean( value ) && value !== '0';
				box.addEventListener( 'change', () => set( box.checked ) );
				return box;
			}

			if ( field.type === 'select' ) {
				return new ds.Dropdown( {
					options: [ '', ...( field.choices || [] ) ].map( ( c ) => [ c, c || 'None' ] ),
					value: value || '',
					onChange: set,
				} ).el;
			}

			if ( field.type === 'textarea' ) {
				const area = el( 'textarea' );

				area.rows = 4;
				area.value = value || '';
				area.addEventListener( 'input', () => set( area.value ) );
				return area;
			}

			if ( field.type === 'image' ) {
				return this.image( value || '', set );
			}

			const input = el( 'input' );
			const types = { number: 'number', url: 'url', email: 'email', date: 'date' };

			input.type = types[ field.type ] || 'text';
			input.value = value === null || value === undefined ? '' : value;

			if ( field.maxLength ) {
				input.maxLength = field.maxLength;
			}

			if ( field.type === 'number' ) {
				if ( field.min !== null && field.min !== undefined ) {
					input.min = field.min;
				}

				if ( field.max !== null && field.max !== undefined ) {
					input.max = field.max;
				}
			}

			input.addEventListener( 'input', () => set( field.type === 'number' && input.value !== '' ? Number( input.value ) : input.value ) );
			return input;
		}

		// An image field: a preview and a button that opens the WordPress Media Library (stores the URL).
		image( url, set ) {
			const wrap = el( 'div', 'ds-itemed__image' );
			const preview = el( 'div', 'ds-itemed__preview' );
			const pick = el( 'button', 'ds-btn', url ? 'Change' : 'Choose image' );
			const clear = el( 'button', 'ds-btn', 'Remove' );

			const show = ( value ) => {
				preview.replaceChildren();
				preview.hidden = ! value;
				clear.hidden = ! value;
				pick.textContent = value ? 'Change' : 'Choose image';

				if ( value ) {
					const img = el( 'img' );

					img.src = value;
					img.alt = '';
					preview.append( img );
				}
			};

			pick.type = 'button';
			clear.type = 'button';
			pick.addEventListener( 'click', () => {
				if ( ! window.wp || ! window.wp.media ) {
					return;
				}

				const frame = window.wp.media( { title: 'Choose image', library: { type: 'image' }, multiple: false } );

				frame.on( 'select', () => {
					const chosen = frame.state().get( 'selection' ).first().toJSON();

					set( chosen.url );
					show( chosen.url );
				} );
				frame.open();
			} );
			clear.addEventListener( 'click', () => {
				set( '' );
				show( '' );
			} );

			show( url );
			wrap.append( preview, pick, clear );
			return wrap;
		}

		async save( button ) {
			button.disabled = true;
			this.status.textContent = 'Saving…';
			this.status.classList.remove( 'is-error' );

			try {
				const saved = await ds.Api.saveContentItem( { ...this.item, type: this.type.slug } );

				this.dirty = false;
				this.item = { ...saved, meta: { ...saved.meta } };
				this.onSaved( saved );
				this.render();
				this.status.textContent = 'Saved';
			} catch ( error ) {
				button.disabled = false;
				this.status.textContent = error.message || 'Could not save.';
				this.status.classList.add( 'is-error' );
			}
		}
	}

	ds.ItemEditor = ItemEditor;
} )( window.DeskStudio );
