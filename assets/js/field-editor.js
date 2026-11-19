( function ( ds ) {
	'use strict';

	// Content hub > Fields: one card per field of a content type.
	// Card head: type mark, name, key, required star, tabs, open/close, delete.
	// Tabs: General (type, help text, default), Advanced (choices for a select), Validation
	// (max length, min/max), Conditions (later).
	// The key is made from the name while the field is new, and fixed once saved (values are stored
	// under it). Fields are used in Gutenberg with Block Bindings: a block is connected to a field.
	class FieldEditor {
		static TYPES = [
			[ 'text', 'Text', 'T' ],
			[ 'textarea', 'Long text', '¶' ],
			[ 'number', 'Number', '#' ],
			[ 'url', 'URL', '↗' ],
			[ 'email', 'Email', '@' ],
			[ 'image', 'Image', '▣' ],
			[ 'select', 'Select', '▾' ],
			[ 'toggle', 'Toggle', '◐' ],
			[ 'date', 'Date', '▦' ],
		];

		static TABS = [
			[ 'general', 'General' ],
			[ 'advanced', 'Advanced' ],
			[ 'validation', 'Validation' ],
			[ 'conditions', 'Conditions' ],
		];

		// onChange(): something was edited (the hub shows "unsaved").
		constructor( container, onChange ) {
			this.container = container;
			this.onChange = onChange;
			this.fields = [];
		}

		static mark( type ) {
			const found = FieldEditor.TYPES.find( ( t ) => t[ 0 ] === type );
			return found ? found[ 2 ] : 'T';
		}

		static label( type ) {
			const found = FieldEditor.TYPES.find( ( t ) => t[ 0 ] === type );
			return found ? found[ 1 ] : type;
		}

		// "Street address" -> "street_address"
		static keyOf( label ) {
			const key = String( label ).toLowerCase().normalize( 'NFD' ).replace( /[̀-ͯ]/g, '' ).replace( /[^a-z0-9]+/g, '_' ).replace( /^_+|_+$/g, '' );
			const safe = /^[a-z]/.test( key ) ? key : 'field_' + key;
			return safe.slice( 0, 40 ).replace( /_+$/, '' ) || 'field';
		}

		set( fields ) {
			this.fields = fields.map( ( field ) => ( { ...field, saved: true, open: false, tab: 'general' } ) );
			this.render();
		}

		// Fields as the server wants them (no editor state).
		get() {
			return this.fields.map( ( { saved, open, tab, ...field } ) => field ); // eslint-disable-line no-unused-vars
		}

		add() {
			const field = { key: '', label: 'New field', type: 'text', help: '', default: '', required: false, saved: false, open: true, tab: 'general' };

			field.key = this.uniqueKey( FieldEditor.keyOf( field.label ), field );
			this.fields.push( field );
			this.render();
			this.onChange();

			const input = this.container.lastElementChild && this.container.lastElementChild.querySelector( '.ds-fieldcard__name' );

			if ( input ) {
				input.focus();
				input.select();
			}
		}

		uniqueKey( base, self ) {
			const taken = new Set( this.fields.filter( ( f ) => f !== self ).map( ( f ) => f.key ) );
			let key = base;

			for ( let i = 2; taken.has( key ); i++ ) {
				key = base + '_' + i;
			}

			return key;
		}

		scrollTo( index ) {
			const card = this.container.children[ index ];

			if ( card ) {
				this.fields[ index ].open = true;
				this.render();
				this.container.children[ index ].scrollIntoView( { behavior: 'smooth', block: 'start' } );
			}
		}

		render() {
			if ( ! this.fields.length ) {
				const empty = document.createElement( 'p' );

				empty.className = 'ds-note';
				empty.textContent = 'No fields yet. Press + to add one (for example Client, Price, Phone).';
				this.container.replaceChildren( empty );
				return;
			}

			this.container.replaceChildren( ...this.fields.map( ( field, index ) => this.card( field, index ) ) );
		}

		rerender( field ) {
			const index = this.fields.indexOf( field );
			const old = this.container.children[ index ];

			if ( old ) {
				old.replaceWith( this.card( field, index ) );
			}
		}

		card( field, index ) {
			const card = el( 'section', 'ds-fieldcard' + ( field.open ? ' is-open' : '' ) );
			const head = el( 'header', 'ds-fieldcard__head' );
			const mark = el( 'span', 'ds-fieldcard__mark', FieldEditor.mark( field.type ) );
			const name = el( 'input', 'ds-fieldcard__name' );
			const key = el( 'span', 'ds-fieldcard__key', field.key );
			const star = el( 'button', 'ds-fieldcard__star' + ( field.required ? ' is-on' : '' ), '*' );
			const tabs = el( 'div', 'ds-fieldcard__tabs' );
			const toggle = el( 'button', 'ds-iconbtn ds-fieldcard__toggle', field.open ? '▴' : '▾' );
			const remove = el( 'button', 'ds-iconbtn ds-fieldcard__remove', '×' );

			mark.title = FieldEditor.label( field.type );
			name.type = 'text';
			name.value = field.label;
			name.spellcheck = false;
			name.addEventListener( 'input', () => {
				field.label = name.value;

				if ( ! field.saved ) {
					field.key = this.uniqueKey( FieldEditor.keyOf( name.value ), field );
					key.textContent = field.key;
				}

				this.onChange();
			} );

			key.title = field.saved ? 'Code key (fixed: saved values are stored under it)' : 'Code key (follows the name until you save)';
			key.classList.toggle( 'is-fixed', field.saved );

			star.type = 'button';
			star.title = field.required ? 'Required (marked for editors; WordPress does not enforce it)' : 'Not required';
			star.addEventListener( 'click', () => {
				field.required = ! field.required;
				this.onChange();
				this.rerender( field );
			} );

			FieldEditor.TABS.forEach( ( [ id, label ] ) => {
				const tab = el( 'button', 'ds-fieldcard__tab' + ( field.open && field.tab === id ? ' is-active' : '' ), label );

				tab.type = 'button';
				tab.addEventListener( 'click', () => {
					field.tab = id;
					field.open = true;
					this.rerender( field );
				} );
				tabs.append( tab );
			} );

			toggle.type = 'button';
			toggle.title = field.open ? 'Close' : 'Open';
			toggle.addEventListener( 'click', () => {
				field.open = ! field.open;
				this.rerender( field );
			} );

			remove.type = 'button';
			remove.title = 'Delete field';
			remove.addEventListener( 'click', () => {
				const note = field.saved ? ' Values already saved in posts stay in the database but are no longer shown.' : '';

				if ( window.confirm( 'Delete the field "' + field.label + '"?' + note ) ) {
					this.fields.splice( this.fields.indexOf( field ), 1 );
					this.render();
					this.onChange();
				}
			} );

			head.append( mark, name, key, star, tabs, toggle, remove );
			card.append( head );

			if ( field.open ) {
				card.append( this.body( field ) );
			}

			return card;
		}

		body( field ) {
			const body = el( 'div', 'ds-fieldcard__body' );

			if ( field.tab === 'general' ) {
				const type = el( 'select' );

				FieldEditor.TYPES.forEach( ( [ id, label ] ) => {
					const option = el( 'option', '', label );

					option.value = id;
					option.selected = id === field.type;
					type.append( option );
				} );

				type.addEventListener( 'change', () => {
					field.type = type.value;
					field.default = field.type === 'toggle' ? false : field.type === 'number' ? 0 : '';
					this.onChange();
					this.rerender( field );
				} );

				body.append(
					row( 'Type', 'What kind of value editors enter.', type ),
					row( 'Help text', 'Shown to editors next to the field.', this.text( field, 'help', 'Add help text…' ) ),
					row( 'Default value', 'Value for newly created items.', this.defaultInput( field ) ),
					el( 'p', 'ds-note ds-fieldcard__hint', 'Use it in Gutenberg: select a heading, paragraph, image or button, open Attributes in the block settings, and connect it to "' + ( field.label || field.key ) + '".' )
				);
			} else if ( field.tab === 'advanced' ) {
				if ( field.type === 'select' ) {
					const choices = el( 'textarea' );

					choices.rows = 4;
					choices.value = ( field.choices || [] ).join( '\n' );
					choices.placeholder = 'One choice per line';
					choices.addEventListener( 'input', () => {
						field.choices = choices.value.split( '\n' ).map( ( c ) => c.trim() ).filter( Boolean );
						this.onChange();
					} );
					body.append( row( 'Choices', 'The values editors can pick from, one per line.', choices ) );
				} else {
					body.append( el( 'p', 'ds-note', 'Nothing extra for a ' + FieldEditor.label( field.type ).toLowerCase() + ' field.' ) );
				}
			} else if ( field.tab === 'validation' ) {
				if ( field.type === 'text' || field.type === 'textarea' ) {
					body.append( row( 'Max length', 'Longer values are cut on save. Empty or 0 = no limit.', this.number( field, 'maxLength' ) ) );
				} else if ( field.type === 'number' ) {
					body.append(
						row( 'Minimum', 'Smaller values are raised to this on save.', this.number( field, 'min' ) ),
						row( 'Maximum', 'Bigger values are lowered to this on save.', this.number( field, 'max' ) )
					);
				} else {
					body.append( el( 'p', 'ds-note', 'Values are checked for their type on save (a valid ' + FieldEditor.label( field.type ).toLowerCase() + ').' ) );
				}
			} else {
				body.append( el( 'p', 'ds-note', 'Show this field only when another field has a value: coming later.' ) );
			}

			return body;
		}

		text( field, prop, placeholder ) {
			const input = el( 'input' );

			input.type = 'text';
			input.value = field[ prop ] || '';
			input.placeholder = placeholder;
			input.addEventListener( 'input', () => {
				field[ prop ] = input.value;
				this.onChange();
			} );
			return input;
		}

		number( field, prop ) {
			const input = el( 'input' );

			input.type = 'number';
			input.value = field[ prop ] === null || field[ prop ] === undefined ? '' : field[ prop ];
			input.addEventListener( 'input', () => {
				field[ prop ] = input.value === '' ? null : Number( input.value );
				this.onChange();
			} );
			return input;
		}

		defaultInput( field ) {
			if ( field.type === 'toggle' ) {
				const box = el( 'input' );

				box.type = 'checkbox';
				box.checked = Boolean( field.default );
				box.addEventListener( 'change', () => {
					field.default = box.checked;
					this.onChange();
				} );
				return box;
			}

			if ( field.type === 'select' ) {
				const select = el( 'select' );

				[ '', ...( field.choices || [] ) ].forEach( ( choice ) => {
					const option = el( 'option', '', choice || 'No default' );

					option.value = choice;
					option.selected = choice === field.default;
					select.append( option );
				} );
				select.addEventListener( 'change', () => {
					field.default = select.value;
					this.onChange();
				} );
				return select;
			}

			if ( field.type === 'number' ) {
				return this.number( field, 'default' );
			}

			const input = this.text( field, 'default', 'No default value' );

			if ( field.type === 'date' ) {
				input.type = 'date';
			}

			return input;
		}
	}

	function el( tag, className = '', text = '' ) {
		const node = document.createElement( tag );

		if ( className ) {
			node.className = className;
		}

		if ( text ) {
			node.textContent = text;
		}

		return node;
	}

	// A labelled row: name and hint on the left, the control on the right.
	function row( label, hint, control ) {
		const wrap = el( 'div', 'ds-fieldrow' );
		const text = el( 'div', 'ds-fieldrow__text' );

		text.append( el( 'span', 'ds-fieldrow__label', label ), el( 'span', 'ds-fieldrow__hint', hint ) );
		wrap.append( text, control );
		return wrap;
	}

	FieldEditor.el = el;
	FieldEditor.row = row;
	ds.FieldEditor = FieldEditor;
} )( window.DeskStudio );
