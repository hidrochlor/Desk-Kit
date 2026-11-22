( function ( ds ) {
	'use strict';

	// The Components panel: reusable pieces built once and used many times, each copy with its
	// own values. Lists the components (how often each is used), makes new ones, inserts a copy at
	// the selection, deletes unused ones. While one is being edited (canvas and Structure show it),
	// its name and properties are edited here too.
	//
	// handlers: onEdit( component ), onInsert( name ), onBack(), onChanged() (list or props saved).
	class ComponentPanel {
		static TYPES = [
			{ value: 'text', label: 'Text' },
			{ value: 'textarea', label: 'Long text' },
			{ value: 'url', label: 'Link (address)' },
			{ value: 'image', label: 'Image' },
			{ value: 'number', label: 'Number' },
		];

		static ICONS = {
			insert: '<path d="M12 5v14M5 12h14"/>',
			edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
			delete: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
		};

		constructor( container, newButton, store, handlers ) {
			this.container = container;
			this.store = store;
			this.on = handlers;
			this.editing = ''; // the component being edited, or ''
			this.draft = null; // its title and props while being edited: { title, props }
			this.dirty = false;

			new ds.NewDialog( newButton, {
				title: 'New component',
				label: 'Name',
				placeholder: 'e.g. Car card, Call to action',
				hint: ( value ) => {
					const name = ComponentPanel.slug( value );
					return name ? 'Makes components/' + name + '.html, its properties, styles and script.' : '';
				},
				create: async ( value ) => {
					const made = await ds.Api.createLibraryItem( value );
					await this.store.load();
					this.on.onChanged();
					this.on.onEdit( made );
				},
			} );
		}

		static slug( value ) {
			return String( value || '' ).toLowerCase().replace( /[^a-z0-9]+/g, '-' ).replace( /^-+|-+$/g, '' );
		}

		// name: the component now open on the canvas, or '' (a page).
		setEditing( name ) {
			if ( name !== this.editing ) {
				const component = this.store.find( name );

				this.editing = name;
				this.draft = component ? { title: component.title, props: component.props.map( ( prop ) => ( { ...prop, saved: true } ) ) } : null;
				this.dirty = false;
			}

			this.render();
		}

		render() {
			const list = this.store.components();
			const nodes = [];

			if ( this.editing ) {
				nodes.push( this.editor() );
			}

			if ( ! list.length ) {
				nodes.push( this.note( 'No components yet. Press + to make one: build it like a section, give it properties, then insert copies anywhere.' ) );
			} else {
				nodes.push( this.note( 'Select a place in Structure, then insert a copy. Click a component to edit it.' ) );
				nodes.push( ...list.map( ( component ) => this.row( component ) ) );
			}

			this.container.replaceChildren( ...nodes );
		}

		row( component ) {
			const row = document.createElement( 'div' );
			const open = document.createElement( 'button' );
			const title = document.createElement( 'span' );
			const used = document.createElement( 'span' );
			const tools = document.createElement( 'span' );

			row.className = 'ds-comp' + ( component.name === this.editing ? ' is-active' : '' );
			open.type = 'button';
			open.className = 'ds-comp__open';
			open.title = 'Edit ' + component.title;
			title.className = 'ds-comp__title';
			title.textContent = component.title;
			used.className = 'ds-comp__used';
			used.textContent = component.used ? 'used ' + component.used + '×' : 'not used';
			open.append( title, used );
			open.addEventListener( 'click', () => this.on.onEdit( component ) );

			tools.className = 'ds-comp__tools';

			if ( component.name !== this.editing ) {
				tools.append( this.iconButton( 'insert', 'Insert a copy at the selection', () => this.on.onInsert( component.name ) ) );
			}

			if ( ! component.used ) {
				tools.append( this.iconButton( 'delete', 'Delete ' + component.title, () => this.remove( component ) ) );
			}

			row.append( open, tools );
			return row;
		}

		async remove( component ) {
			if ( ! window.confirm( 'Delete the component "' + component.title + '" and its files? Files you committed can be brought back from Git.' ) ) {
				return;
			}

			try {
				await ds.Api.deleteLibraryItem( component.name );
				Object.values( component.files ).filter( Boolean ).forEach( ( path ) => ds.EditorPane.forgetAll( path ) );
				await this.store.load();

				if ( this.editing === component.name ) {
					this.on.onBack();
				}

				this.on.onChanged();
				this.render();
			} catch ( error ) {
				window.alert( error.message || 'Could not delete it.' );
			}
		}

		// ---- The open component: name and properties ----

		editor() {
			const box = document.createElement( 'div' );
			const head = document.createElement( 'div' );
			const back = document.createElement( 'button' );
			const save = document.createElement( 'button' );
			const status = document.createElement( 'span' );
			const name = document.createElement( 'input' );
			const list = document.createElement( 'div' );
			const add = document.createElement( 'button' );

			box.className = 'ds-compedit';
			head.className = 'ds-compedit__head';
			back.type = 'button';
			back.className = 'ds-btn';
			back.textContent = '← Page';
			back.title = 'Back to the page';
			back.addEventListener( 'click', () => this.leave() );
			status.className = 'ds-compedit__status';
			status.textContent = this.dirty ? 'Unsaved' : '';
			save.type = 'button';
			save.className = 'ds-btn ds-btn--primary';
			save.textContent = 'Save';
			save.addEventListener( 'click', () => this.save( status, save ) );
			head.append( back, status, save );

			name.type = 'text';
			name.className = 'ds-compedit__name';
			name.value = this.draft.title;
			name.setAttribute( 'aria-label', 'Component name' );
			name.addEventListener( 'input', () => {
				this.draft.title = name.value;
				this.changed( status );
			} );

			list.className = 'ds-compedit__props';
			this.draft.props.forEach( ( prop, index ) => list.append( this.propRow( prop, index, status ) ) );

			add.type = 'button';
			add.className = 'ds-btn';
			add.textContent = '+ Property';
			add.addEventListener( 'click', () => {
				this.draft.props.push( { key: '', label: '', type: 'text', default: '', saved: false } );
				this.dirty = true;
				this.render();
				const inputs = this.container.querySelectorAll( '.ds-compedit__label' );
				inputs[ inputs.length - 1 ].focus();
			} );

			box.append( head, name, this.note( 'Properties: what each copy can change. Connect an element to one in the Selected panel ("from property").' ), list, add );
			return box;
		}

		// One property, drawn like a copy's property in the Selected panel: type mark, name (bold),
		// code name and type, default.
		propRow( prop, index, status ) {
			const row = document.createElement( 'div' );
			const mark = document.createElement( 'span' );
			const body = document.createElement( 'div' );
			const top = document.createElement( 'div' );
			const label = document.createElement( 'input' );
			const meta = document.createElement( 'div' );
			const key = document.createElement( 'span' );
			const def = document.createElement( 'input' );
			const remove = this.iconButton( 'delete', 'Remove this property', () => {
				this.draft.props.splice( index, 1 );
				this.dirty = true;
				this.render();
			} );
			const type = new ds.Dropdown( {
				className: 'ds-cv__source',
				options: ComponentPanel.TYPES,
				value: prop.type,
				onChange: ( value ) => {
					prop.type = value;
					mark.textContent = ds.ComponentValues.MARKS[ value ] || 'T';
					this.changed( status );
				},
			} );

			row.className = 'ds-cv__row ds-compedit__prop';
			mark.className = 'ds-cv__mark';
			mark.textContent = ds.ComponentValues.MARKS[ prop.type ] || 'T';
			body.className = 'ds-cv__body';
			top.className = 'ds-compedit__top';
			meta.className = 'ds-compedit__meta';

			label.type = 'text';
			label.className = 'ds-compedit__label';
			label.placeholder = 'Name, e.g. Price';
			label.value = prop.label;
			label.setAttribute( 'aria-label', 'Property name' );
			key.className = 'ds-compedit__key';
			key.textContent = prop.key || 'code_name';
			key.title = prop.saved ? 'Code name (fixed: copies use it)' : 'Code name (follows the name until saved)';
			label.addEventListener( 'input', () => {
				prop.label = label.value;

				if ( ! prop.saved ) {
					prop.key = label.value.toLowerCase().replace( /[^a-z0-9]+/g, '_' ).replace( /^_+|_+$/g, '' ).replace( /^[^a-z]+/, '' );
					key.textContent = prop.key || 'code_name';
				}

				this.changed( status );
			} );

			def.type = 'text';
			def.className = 'ds-compedit__default';
			def.placeholder = 'Default (empty)';
			def.value = prop.default;
			def.setAttribute( 'aria-label', 'Default value' );
			def.addEventListener( 'input', () => {
				prop.default = def.value;
				this.changed( status );
			} );

			top.append( label, remove );
			meta.append( key, type.el );
			body.append( top, meta, def );
			row.append( mark, body );
			return row;
		}

		changed( status ) {
			this.dirty = true;
			status.textContent = 'Unsaved';
		}

		async save( status, button ) {
			const keys = this.draft.props.map( ( prop ) => prop.key );

			if ( keys.some( ( key ) => ! key ) ) {
				status.textContent = 'Every property needs a label.';
				return;
			}

			if ( new Set( keys ).size !== keys.length ) {
				status.textContent = 'Two properties have the same code name.';
				return;
			}

			button.disabled = true;
			status.textContent = 'Saving…';

			try {
				const saved = await ds.Api.saveLibraryItem( this.editing, this.draft.title, this.draft.props.map( ( { key, label, type, default: value } ) => ( { key, label, type, default: value } ) ) );

				await this.store.load();
				this.draft = { title: saved.title, props: saved.props.map( ( prop ) => ( { ...prop, saved: true } ) ) };
				this.dirty = false;
				this.on.onChanged();
				this.render();
			} catch ( error ) {
				button.disabled = false;
				status.textContent = error.message || 'Could not save.';
			}
		}

		// "+ New property" from the Selected panel: adds one named after the element, saves it.
		async addProp( label, value, type = 'text' ) {
			if ( ! this.editing ) {
				return null;
			}

			const base = ( label || 'text' ).toLowerCase().replace( /[^a-z0-9]+/g, '_' ).replace( /^_+|_+$/g, '' ).replace( /^[^a-z]+/, '' ) || 'text';
			const taken = new Set( this.draft.props.map( ( prop ) => prop.key ) );
			let key = base;

			for ( let i = 2; taken.has( key ); i++ ) {
				key = base + '_' + i;
			}

			this.draft.props.push( { key, label: label || key, type, default: value || '', saved: false } );
			await this.save( document.createElement( 'span' ), document.createElement( 'button' ) );
			return key;
		}

		leave() {
			if ( this.dirty && ! window.confirm( 'The properties have unsaved changes. Leave them?' ) ) {
				return;
			}

			this.dirty = false;
			this.on.onBack();
		}

		iconButton( icon, title, run ) {
			const button = document.createElement( 'button' );

			button.type = 'button';
			button.className = 'ds-node__btn';
			button.title = title;
			button.setAttribute( 'aria-label', title );
			button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ComponentPanel.ICONS[ icon ] + '</svg>';
			button.addEventListener( 'click', ( event ) => {
				event.stopPropagation();
				run();
			} );
			return button;
		}

		note( text ) {
			const note = document.createElement( 'p' );

			note.className = 'ds-note';
			note.textContent = text;
			return note;
		}
	}

	ds.ComponentPanel = ComponentPanel;
} )( window.DeskStudio );
