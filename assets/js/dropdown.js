( function ( ds ) {
	'use strict';

	// Studio's own dropdown, used instead of <select>. A native select's list is drawn by Windows,
	// outside the page's styles (dim options, a loud white/blue highlight); this one is drawn by us.
	// The list opens in Studio's root with fixed position, so scrolling panels never clip it.
	// Keys: Enter/Space/Down open; Up/Down move; Enter picks; Esc closes; a letter jumps to it.
	//
	//   const dd = new ds.Dropdown( { options: [ { value, label, icon } ] | [ [ value, label ] ], value, onChange } );
	//   panel.append( dd.el );
	class Dropdown {
		static CHEVRON = '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

		constructor( { options = [], value = '', onChange = () => {}, className = '' } = {} ) {
			this.onChange = onChange;
			this.menu = null;
			this.active = -1;

			this.el = document.createElement( 'button' );
			this.el.type = 'button';
			this.el.className = 'ds-dd' + ( className ? ' ' + className : '' );
			this.el.setAttribute( 'aria-haspopup', 'listbox' );
			this.el.setAttribute( 'aria-expanded', 'false' );
			this.labelEl = document.createElement( 'span' );
			this.labelEl.className = 'ds-dd__label';
			this.el.append( this.labelEl );
			this.el.insertAdjacentHTML( 'beforeend', Dropdown.CHEVRON );

			this.el.addEventListener( 'click', () => ( this.menu ? this.close() : this.open() ) );
			this.el.addEventListener( 'keydown', ( event ) => this.key( event ) );

			this.setOptions( options, value );
		}

		static normalise( option ) {
			return Array.isArray( option ) ? { value: option[ 0 ], label: option[ 1 ] } : option;
		}

		setOptions( options, value = this.value ) {
			this.options = options.map( Dropdown.normalise );
			// A value that is not in the list (a post type Studio does not know yet, a field that was
			// removed) stays visible as it is, never silently replaced by the first option.
			if ( value && ! this.options.some( ( o ) => o.value === value ) ) {
				this.options = [ ...this.options, { value, label: value + ' (not found)' } ];
			}

			this.value = this.options.some( ( o ) => o.value === value ) ? value : this.options.length ? this.options[ 0 ].value : '';
			this.paint();
		}

		set( value ) {
			this.value = value;
			this.paint();
		}

		paint() {
			const option = this.options.find( ( o ) => o.value === this.value );

			this.labelEl.replaceChildren();

			if ( option && option.icon ) {
				this.labelEl.insertAdjacentHTML( 'afterbegin', option.icon );
			}

			this.labelEl.append( document.createTextNode( option ? option.label : '' ) );
		}

		open() {
			if ( this.menu || this.el.disabled ) {
				return;
			}

			const root = this.el.closest( '.ds' ) || document.body;
			const menu = document.createElement( 'div' );

			menu.className = 'ds-dd__menu';
			menu.setAttribute( 'role', 'listbox' );

			this.options.forEach( ( option, index ) => {
				const item = document.createElement( 'div' );

				item.className = 'ds-dd__option' + ( option.value === this.value ? ' is-selected' : '' );
				item.setAttribute( 'role', 'option' );
				item.setAttribute( 'aria-selected', option.value === this.value ? 'true' : 'false' );

				if ( option.icon ) {
					item.insertAdjacentHTML( 'afterbegin', option.icon );
				}

				item.append( document.createTextNode( option.label ) );
				item.addEventListener( 'pointerenter', () => this.highlight( index ) );
				item.addEventListener( 'pointerdown', ( event ) => event.preventDefault() ); // keep focus on the button
				item.addEventListener( 'click', () => this.pick( index ) );
				menu.append( item );
			} );

			root.append( menu );
			this.menu = menu;
			this.place();
			this.highlight( Math.max( 0, this.options.findIndex( ( o ) => o.value === this.value ) ) );
			this.el.setAttribute( 'aria-expanded', 'true' );
			this.el.classList.add( 'is-open' );

			this.outside = ( event ) => {
				if ( ! this.el.contains( event.target ) && ! menu.contains( event.target ) ) {
					this.close();
				}
			};
			this.away = ( event ) => {
				if ( ! menu.contains( event.target ) ) {
					this.close();
				}
			};

			document.addEventListener( 'pointerdown', this.outside, true );
			window.addEventListener( 'scroll', this.away, true );
			window.addEventListener( 'resize', this.away );
		}

		// Under the button, as wide as it; above it when there is no room below.
		place() {
			const box = this.el.getBoundingClientRect();
			const height = Math.min( this.menu.scrollHeight, 280 );
			const below = window.innerHeight - box.bottom - 8;
			const up = below < height && box.top > below;

			this.menu.style.left = box.left + 'px';
			this.menu.style.minWidth = box.width + 'px';
			this.menu.style.maxHeight = '280px';
			this.menu.style.top = ( up ? box.top - height - 4 : box.bottom + 4 ) + 'px';
		}

		close() {
			if ( ! this.menu ) {
				return;
			}

			this.menu.remove();
			this.menu = null;
			this.el.setAttribute( 'aria-expanded', 'false' );
			this.el.classList.remove( 'is-open' );
			document.removeEventListener( 'pointerdown', this.outside, true );
			window.removeEventListener( 'scroll', this.away, true );
			window.removeEventListener( 'resize', this.away );
		}

		highlight( index ) {
			if ( ! this.menu ) {
				return;
			}

			const items = this.menu.children;

			this.active = Math.max( 0, Math.min( index, items.length - 1 ) );
			[ ...items ].forEach( ( item, i ) => item.classList.toggle( 'is-active', i === this.active ) );

			if ( items[ this.active ] ) {
				items[ this.active ].scrollIntoView( { block: 'nearest' } );
			}
		}

		pick( index ) {
			const option = this.options[ index ];

			this.close();
			this.el.focus();

			if ( option && option.value !== this.value ) {
				this.value = option.value;
				this.paint();
				this.onChange( option.value );
			}
		}

		key( event ) {
			const open = Boolean( this.menu );

			if ( event.key === 'Escape' && open ) {
				event.preventDefault();
				event.stopPropagation();
				this.close();
			} else if ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) {
				event.preventDefault();

				if ( ! open ) {
					this.open();
				} else {
					this.highlight( this.active + ( event.key === 'ArrowDown' ? 1 : -1 ) );
				}
			} else if ( event.key === 'Enter' || event.key === ' ' ) {
				event.preventDefault();

				if ( open ) {
					this.pick( this.active );
				} else {
					this.open();
				}
			} else if ( event.key === 'Tab' && open ) {
				this.close();
			} else if ( event.key.length === 1 && /\S/.test( event.key ) ) {
				// Jump to the next option starting with that letter.
				const letter = event.key.toLowerCase();
				const start = open ? this.active + 1 : this.options.findIndex( ( o ) => o.value === this.value ) + 1;
				const order = [ ...this.options.keys() ].map( ( i ) => ( i + start ) % this.options.length );
				const found = order.find( ( i ) => this.options[ i ].label.toLowerCase().startsWith( letter ) );

				if ( found !== undefined ) {
					if ( open ) {
						this.highlight( found );
					} else {
						this.value = this.options[ found ].value;
						this.paint();
						this.onChange( this.value );
					}
				}
			}
		}
	}

	ds.Dropdown = Dropdown;
} )( window.DeskStudio );
