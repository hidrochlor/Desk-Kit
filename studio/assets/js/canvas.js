( function ( ds ) {
	'use strict';

	// The centre panel: the real site in a frame.
	//
	// Nothing should flash. A reload never blanks the page you look at: a second, hidden frame
	// loads the page behind it and takes its place once it is ready (same scroll). An HTML edit
	// does not reload at all: update() fetches the new page and changes only what differs.
	class Canvas {
		constructor( frame, url ) {
			this.frame = frame; // the frame on show (it is replaced on every reload)
			this.wrap = frame.parentElement;
			this.url = url;
			this.timer = null;
			this.pending = null; // the hidden frame loading behind the shown one
			this.liveCss = null; // CSS of unsaved SCSS (live preview), shown instead of main.css
			this.loadHooks = []; // run when a new page is on show (CanvasPicker attaches)
			this.updateHooks = []; // run after update() changed the page in place

			this.bind( frame );
		}

		// fn() after every new page is on show.
		onLoad( fn ) {
			this.loadHooks.push( fn );
		}

		// fn() after an in-place update.
		onUpdate( fn ) {
			this.updateHooks.push( fn );
		}

		bind( frame ) {
			frame.addEventListener( 'load', () => {
				if ( frame === this.pending ) {
					this.reveal( frame );
				} else if ( frame === this.frame ) {
					this.prepare();
				}
			} );
		}

		// A new page is on show: Studio's touches, live CSS, then the hooks.
		prepare() {
			this.tidyFrame();
			this.applyLiveCss();
			this.loadHooks.forEach( ( fn ) => fn() );
		}

		// The hidden frame finished loading: it takes the old one's place, at the same scroll,
		// all in one step, so no blank page is ever painted.
		reveal( next ) {
			const old = this.frame;
			let top = 0;

			try {
				top = next.keepScroll ? old.contentWindow.scrollY : 0;
			} catch ( error ) {
				// Keep 0.
			}

			this.pending = null;
			this.frame = next;
			this.prepare();

			try {
				next.contentWindow.scrollTo( { top, behavior: 'instant' } );
			} catch ( error ) {
				// Another origin: leave it.
			}

			old.remove();
			next.id = old.id;
			next.classList.remove( 'is-behind' );
		}

		// Loads an address in a hidden frame behind the shown one (see reveal).
		// keepScroll: the same page again (stay where you were), not another page (go to the top).
		swapTo( url, keepScroll ) {
			if ( this.pending ) {
				this.pending.remove();
			}

			const next = document.createElement( 'iframe' );

			next.className = this.frame.className.replace( ' is-behind', '' ) + ' is-behind';
			next.title = this.frame.title;
			next.keepScroll = keepScroll;
			this.bind( next );
			next.src = url;
			this.frame.after( next );
			this.pending = next;
		}

		// The address on show (the page may have added a #hash or query), else the last one asked for.
		current() {
			try {
				const href = this.frame.contentWindow.location.href;
				return href && href !== 'about:blank' ? href : this.url;
			} catch ( error ) {
				return this.url;
			}
		}

		// Shows an HTML change without reloading: fetches the page as the server now draws it and
		// changes only what differs inside .wp-site-blocks (plus WordPress's block CSS). A page that
		// needs a new script or stylesheet file is reloaded instead (behind the scenes).
		async update() {
			let doc;

			try {
				doc = this.frame.contentDocument;
			} catch ( error ) {
				doc = null;
			}

			const root = doc && doc.querySelector( '.wp-site-blocks' );

			if ( ! root || this.pending ) {
				this.reload();
				return;
			}

			let response;
			let next;

			try {
				response = await fetch( this.current(), { credentials: 'same-origin', cache: 'no-store' } );
				next = new DOMParser().parseFromString( await response.text(), 'text/html' );
			} catch ( error ) {
				this.reload();
				return;
			}

			// The page was replaced while the request ran: nothing to patch.
			if ( this.frame.contentDocument !== doc ) {
				return;
			}

			if ( ! response.ok || ! ds.DomMorph.sameFiles( doc, next ) || ! ds.DomMorph.morph( root, next.querySelector( '.wp-site-blocks' ) ) ) {
				this.reload();
				return;
			}

			ds.DomMorph.styles( doc, next );
			this.updateHooks.forEach( ( fn ) => fn() );
		}

		// Live preview of unsaved SCSS: css replaces main.css in the page; null goes back to main.css.
		// later: a new main.css is loading (refreshStyles); switch back once it is in, so nothing flashes.
		setLiveCss( css, later = false ) {
			this.liveCss = css;

			if ( ! later ) {
				this.applyLiveCss();
			}
		}

		mainSheets( doc ) {
			return [ ...doc.querySelectorAll( 'link[rel="stylesheet"]' ) ].filter( ( link ) => /assets\/css\/main\.css/.test( link.href ) );
		}

		// main.css stays in the page but switched off (media "not all"), with the live CSS right
		// after it, so the order of styles in the page does not change.
		applyLiveCss() {
			try {
				const doc = this.frame.contentDocument;
				const links = this.mainSheets( doc );
				let style = doc.getElementById( 'ds-live-css' );

				if ( this.liveCss === null ) {
					if ( style ) {
						style.remove();
					}

					links.forEach( ( link ) => {
						if ( link.dataset.dsMedia !== undefined ) {
							link.media = link.dataset.dsMedia;
							delete link.dataset.dsMedia;
						}
					} );
					return;
				}

				if ( ! links.length ) {
					return;
				}

				if ( ! style ) {
					style = doc.createElement( 'style' );
					style.id = 'ds-live-css';
				}

				links[ links.length - 1 ].after( style );
				style.textContent = this.liveCss;

				links.forEach( ( link ) => {
					if ( link.dataset.dsMedia === undefined ) {
						link.dataset.dsMedia = link.media || 'all';
						link.media = 'not all';
					}
				} );
			} catch ( error ) {
				// Not loaded yet, or another origin. The next load applies it.
			}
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
				window.clearTimeout( this.timer );
				this.swapTo( url, false );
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
					next.onload = () => {
						link.remove();
						this.applyLiveCss();
					};
					link.after( next );
				} );

				if ( ! found ) {
					this.reload();
				}
			} catch ( error ) {
				this.reload();
			}
		}

		// Several parts can ask for a reload at once. Do it once, behind the shown page.
		reload() {
			window.clearTimeout( this.timer );
			this.timer = window.setTimeout( () => {
				// A page already loading behind (another template): load that one again instead.
				this.swapTo( this.pending ? this.pending.src : this.current(), ! this.pending || this.pending.keepScroll );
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
