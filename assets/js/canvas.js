( function ( ds ) {
	'use strict';

	// The centre panel: the real site in a frame.
	class Canvas {
		constructor( frame, url ) {
			this.frame = frame;
			this.wrap = frame.parentElement;
			this.url = url;
			this.timer = null;

			// The site's own scrollbar and toolbar look out of place inside Studio.
			frame.addEventListener( 'load', () => this.tidyFrame() );
		}

		// Same origin, so Studio is allowed to add a small style to the page.
		tidyFrame() {
			try {
				const doc = this.frame.contentDocument;
				const style = doc.createElement( 'style' );

				style.textContent = 'html{scrollbar-width:none;margin-top:0!important}::-webkit-scrollbar{display:none}#wpadminbar{display:none!important}';
				doc.head.append( style );

				// After a click in the canvas, keys go to the site page, and Ctrl+S would open the
				// browser's "Save as". Pass it to Studio instead, which saves the editors.
				doc.addEventListener( 'keydown', ( event ) => {
					if ( ( event.ctrlKey || event.metaKey ) && event.key.toLowerCase() === 's' ) {
						event.preventDefault();
						document.dispatchEvent( new KeyboardEvent( 'keydown', { key: 's', ctrlKey: true, bubbles: true } ) );
					}
				} );
			} catch ( error ) {
				// A page from another origin cannot be styled. Leave it.
			}
		}

		// width in pixels, or '' for full width.
		setWidth( width ) {
			this.wrap.style.width = width ? width + 'px' : '';
		}

		// Shows an address. Does nothing if it is already showing it.
		navigate( url ) {
			if ( url && url !== this.url ) {
				this.url = url;
				this.frame.src = url;
			}
		}

		load() {
			this.frame.src = this.url;
		}

		// For style changes: load the new stylesheet next to the old one and drop the old one
		// when it is ready. The page does not reload, so nothing flashes.
		refreshStyles() {
			try {
				const doc = this.frame.contentDocument;
				let found = false;

				doc.querySelectorAll( 'link[rel="stylesheet"]' ).forEach( ( link ) => {
					if ( ! /assets\/css\/main\.css/.test( link.href ) ) {
						return;
					}

					found = true;
					const next = link.cloneNode();
					const url = new URL( link.href );

					url.searchParams.set( 'ds', Date.now() );
					next.href = url.toString();
					next.onload = () => link.remove();
					link.after( next );
				} );

				if ( ! found ) {
					this.reload();
				}
			} catch ( error ) {
				this.reload();
			}
		}

		// Several parts can ask for a reload at once. Do it once.
		reload() {
			window.clearTimeout( this.timer );
			this.timer = window.setTimeout( () => {
				try {
					this.frame.contentWindow.location.reload();
				} catch ( error ) {
					this.frame.src = this.frame.src;
				}
			}, 80 );
		}
	}

	// The small pills on the canvas edges: drag to change the width of the page shown.
	class CanvasResizer {
		constructor( root, stage, wrap, badge, onResize ) {
			this.root = root;
			this.stage = stage;
			this.wrap = wrap;
			this.badge = badge;
			this.onResize = onResize;

			wrap.querySelectorAll( '.ds-canvas-grip' ).forEach( ( grip ) => this.bind( grip ) );
		}

		bind( grip ) {
			grip.addEventListener( 'pointerdown', ( event ) => {
				event.preventDefault();
				grip.setPointerCapture( event.pointerId );
				this.root.classList.add( 'is-dragging' );
				this.wrap.classList.add( 'is-sizing' );

				const startX = event.clientX;
				const startWidth = this.wrap.offsetWidth;
				const sign = grip.dataset.side === 'right' ? 1 : -1;
				const max = this.stage.clientWidth - 36;

				const move = ( moveEvent ) => {
					// The canvas stays centred, so each edge moves half as far as the total change.
					const width = Math.max( 280, Math.min( max, startWidth + ( moveEvent.clientX - startX ) * sign * 2 ) );

					this.wrap.style.width = Math.round( width ) + 'px';
					this.badge.textContent = Math.round( width ) + ' px';
					this.onResize();
				};

				const stop = () => {
					grip.removeEventListener( 'pointermove', move );
					grip.removeEventListener( 'pointerup', stop );
					this.root.classList.remove( 'is-dragging' );
					this.wrap.classList.remove( 'is-sizing' );
				};

				grip.addEventListener( 'pointermove', move );
				grip.addEventListener( 'pointerup', stop );
			} );
		}
	}

	ds.Canvas = Canvas;
	ds.CanvasResizer = CanvasResizer;
} )( window.DeskStudio );
