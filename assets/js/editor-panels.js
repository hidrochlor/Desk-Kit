( function ( ds ) {
	'use strict';

	// The three editors at the bottom (HTML, Styles, Script): which are open, their widths,
	// the menu that opens and closes them, and the drag lines between them.
	class EditorPanels {
		constructor( root, config, layout, { onSaved, onHtmlChange } ) {
			this.root = root;
			this.slots = config.slots;
			this.layout = layout;
			this.panes = {};
			this.els = {};
			this.pop = root.querySelector( '#ds-editors-pop' );
			this.popButton = root.querySelector( '#ds-toggle-editors' );

			this.state = layout.get( 'panes', {} );
			this.weights = layout.get( 'weights', {} );

			this.slots.forEach( ( key, index ) => {
				const el = root.querySelector( '[data-slot="' + key + '"]' );
				this.els[ key ] = el;

				this.panes[ key ] = new ds.EditorPane( {
					root: el,
					settings: config.editors,
					onSaved,
					onChange: key === 'html' ? onHtmlChange : undefined,
				} );

				el.querySelector( '.ds-slot__close' ).addEventListener( 'click', () => this.setVisible( key, false ) );
				this.addGrip( key, index );
			} );

			this.bindMenu();
			this.apply();
		}

		pane( key ) {
			return this.panes[ key ];
		}

		visibleKeys() {
			return this.slots.filter( ( key ) => this.state[ key ] !== false );
		}

		persist() {
			this.layout.set( 'panes', this.state );
			this.layout.set( 'weights', this.weights );
		}

		setVisible( key, visible ) {
			this.state[ key ] = visible;
			this.persist();
			this.apply();
		}

		apply() {
			const visible = this.visibleKeys();

			// A panel without a width would be squeezed to nothing next to the others. Start even.
			if ( visible.some( ( key ) => ! this.weights[ key ] ) ) {
				this.weights = {};
			}

			this.slots.forEach( ( key ) => {
				const el = this.els[ key ];
				el.hidden = ! visible.includes( key );
				el.classList.toggle( 'is-last', visible[ visible.length - 1 ] === key );
				el.style.flex = this.weights[ key ] ? this.weights[ key ] + ' 1 0' : '';
			} );

			this.pop.querySelectorAll( '[data-slot-toggle]' ).forEach( ( row ) => {
				row.classList.toggle( 'is-on', visible.includes( row.dataset.slotToggle ) );
			} );

			this.root.classList.toggle( 'no-editor', ! visible.length );
			this.popButton.classList.toggle( 'is-active', visible.length > 0 );
			this.refreshAll();
		}

		// CodeMirror draws nothing while hidden or resized. Ask it to redraw.
		refreshAll() {
			this.slots.forEach( ( key ) => this.panes[ key ].refresh() );
		}

		// Opens a file in the pane it belongs to. A pane the user closed stays closed unless
		// reveal is set (the user asked for this one file).
		async open( slot, path, { reveal = false } = {} ) {
			const opened = await this.panes[ slot ].open( path );

			if ( opened && reveal ) {
				this.reveal( slot );
			}

			return opened;
		}

		reveal( slot ) {
			if ( this.state[ slot ] === false ) {
				this.setVisible( slot, true );
			}
		}

		async checkDisk() {
			const results = await Promise.all( this.slots.map( ( key ) => this.panes[ key ].checkDisk() ) );
			return results.some( Boolean );
		}

		addGrip( key, index ) {
			const el = this.els[ key ];
			const grip = document.createElement( 'span' );

			grip.className = 'ds-slot__grip';
			el.append( grip );

			grip.addEventListener( 'pointerdown', ( event ) => {
				const next = this.slots.slice( index + 1 ).find( ( other ) => ! this.els[ other ].hidden );

				if ( ! next ) {
					return;
				}

				event.preventDefault();
				grip.setPointerCapture( event.pointerId );
				this.root.classList.add( 'is-dragging' );

				// Give every open panel its current width as its weight, so only these two change.
				// Measure all first: setting one changes the others.
				const open = this.visibleKeys();
				const widths = open.map( ( k ) => this.els[ k ].offsetWidth );

				open.forEach( ( k, i ) => {
					this.weights[ k ] = widths[ i ];
					this.els[ k ].style.flex = widths[ i ] + ' 1 0';
				} );

				const startX = event.clientX;
				const widthA = this.weights[ key ];
				const total = widthA + this.weights[ next ];

				const move = ( moveEvent ) => {
					const a = Math.max( 120, Math.min( total - 120, widthA + moveEvent.clientX - startX ) );
					this.weights[ key ] = Math.round( a );
					this.weights[ next ] = Math.round( total - a );
					this.els[ key ].style.flex = this.weights[ key ] + ' 1 0';
					this.els[ next ].style.flex = this.weights[ next ] + ' 1 0';
				};

				const stop = () => {
					grip.removeEventListener( 'pointermove', move );
					grip.removeEventListener( 'pointerup', stop );
					this.root.classList.remove( 'is-dragging' );
					this.persist();
					this.refreshAll();
				};

				grip.addEventListener( 'pointermove', move );
				grip.addEventListener( 'pointerup', stop );
			} );
		}

		bindMenu() {
			this.pop.querySelectorAll( '[data-slot-toggle]' ).forEach( ( row ) => {
				row.addEventListener( 'click', () => {
					const key = row.dataset.slotToggle;
					this.setVisible( key, this.state[ key ] === false );
				} );
			} );

			this.popButton.addEventListener( 'click', ( event ) => {
				event.stopPropagation();
				this.pop.hidden = ! this.pop.hidden;
			} );

			document.addEventListener( 'pointerdown', ( event ) => {
				if ( ! this.pop.hidden && ! this.pop.contains( event.target ) && ! this.popButton.contains( event.target ) ) {
					this.pop.hidden = true;
				}
			} );
		}
	}

	ds.EditorPanels = EditorPanels;
} )( window.DeskStudio );
