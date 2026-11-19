( function ( ds ) {
	'use strict';

	const STORE = 'deskStudioLayout';

	// Panel sizes and open/closed state: remembered in the browser, applied as CSS variables.
	// Also owns the drag lines between the main panels.
	class Layout {
		static RULES = {
			side: { variable: '--side-w', axis: 'x', min: 160, max: 480, sign: 1, target: '#ds-side' },
			claude: { variable: '--claude-w', axis: 'x', min: 280, max: 700, sign: -1, target: '#ds-claude' },
			editor: { variable: '--editor-h', axis: 'y', min: 120, max: 700, sign: -1, target: '.ds-editor' },
		};

		constructor( root ) {
			this.root = root;
			this.data = this.read();

			Object.values( Layout.RULES ).forEach( ( rule ) => {
				if ( this.data[ rule.variable ] ) {
					root.style.setProperty( rule.variable, this.data[ rule.variable ] + 'px' );
				}
			} );

			root.querySelectorAll( '[data-split]' ).forEach( ( handle ) => this.bindSplitter( handle ) );
		}

		read() {
			try {
				return JSON.parse( window.localStorage.getItem( STORE ) ) || {};
			} catch ( error ) {
				return {};
			}
		}

		get( key, fallback ) {
			return this.data[ key ] === undefined ? fallback : this.data[ key ];
		}

		set( key, value ) {
			this.data[ key ] = value;
			this.save();
		}

		save() {
			try {
				window.localStorage.setItem( STORE, JSON.stringify( this.data ) );
			} catch ( error ) {
				// Fine: sizes just will not be remembered.
			}
		}

		bindSplitter( handle ) {
			const rule = Layout.RULES[ handle.dataset.split ];

			handle.addEventListener( 'pointerdown', ( event ) => {
				event.preventDefault();
				handle.setPointerCapture( event.pointerId );

				const horizontal = rule.axis === 'x';
				const start = horizontal ? event.clientX : event.clientY;
				const target = this.root.querySelector( rule.target );
				const origin = horizontal ? target.offsetWidth : target.offsetHeight;

				this.root.classList.add( 'is-dragging' );

				const move = ( moveEvent ) => {
					const now = horizontal ? moveEvent.clientX : moveEvent.clientY;
					const size = Math.max( rule.min, Math.min( rule.max, origin + ( now - start ) * rule.sign ) );
					this.root.style.setProperty( rule.variable, size + 'px' );
					this.data[ rule.variable ] = size;
				};

				const stop = () => {
					handle.removeEventListener( 'pointermove', move );
					handle.removeEventListener( 'pointerup', stop );
					this.root.classList.remove( 'is-dragging' );
					this.save();
				};

				handle.addEventListener( 'pointermove', move );
				handle.addEventListener( 'pointerup', stop );
			} );
		}
	}

	ds.Layout = Layout;
} )( window.DeskStudio );
