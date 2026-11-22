( function ( ds ) {
	'use strict';

	// Click-to-select on the canvas, always on. The element under the mouse gets a dashed outline
	// and a click selects it. The canvas never follows links (that would leave the template being
	// edited). The selected element keeps a solid outline, also after the canvas reloads.
	//
	// Elements are found by their place in the page, not by class, so elements without a class yet
	// can be picked too. A place is a list of child positions from the page root (.wp-site-blocks):
	// [ 1, 2, 0 ] = its 2nd child, that one's 3rd child, that one's 1st child. StructureTree turns
	// places into rows and back (resolvePath, pathOf).
	class CanvasPicker {
		static HOVER = 'data-ds-hover';
		static PICKED = 'data-ds-picked';

		// Not blocks: they do not count as positions.
		static IGNORED = /^(STYLE|SCRIPT|LINK|TEMPLATE|NOSCRIPT|META)$/;

		static STYLE =
			'[data-ds-hover]{outline:1px dashed #8b6cf0!important;outline-offset:-1px}' +
			'[data-ds-picked]{outline:2px solid #8b6cf0!important;outline-offset:-2px}' +
			'main,main *{cursor:default!important}';

		// resolve(path) -> { key, used } or null: the row a place belongs to (used = how many steps
		// of the place are that row's own element). onPick(key): a row's element was clicked.
		// onDelete(): Delete or Backspace pressed on the canvas (deletes the selected element).
		// canvas: the Canvas. Its frame is replaced on every reload, so it is always asked for.
		constructor( canvas, { resolve, onPick, onDelete } ) {
			this.canvas = canvas;
			this.resolve = resolve;
			this.onPick = onPick;
			this.onDelete = onDelete;
			this.picked = null; // the place of the selected element

			canvas.onLoad( () => this.attach() );

			// The page changed in place (an HTML edit): outline the selected place again.
			canvas.onUpdate( () => this.mark( this.picked, false ) );
		}

		get frame() {
			return this.canvas.frame;
		}

		// Outlines the element at a place, e.g. after a Structure row was clicked. null clears.
		mark( path, scroll = true ) {
			this.picked = path || null;
			this.clearAttr( CanvasPicker.PICKED );

			const el = path ? this.elementAt( path ) : null;

			if ( ! el ) {
				return;
			}

			el.setAttribute( CanvasPicker.PICKED, '' );

			if ( scroll ) {
				el.scrollIntoView( { block: 'nearest', behavior: 'smooth' } );
			}
		}

		clear() {
			this.mark( null );
		}

		// ---- Inside the frame ----

		doc() {
			try {
				return this.frame.contentDocument && this.frame.contentDocument.documentElement ? this.frame.contentDocument : null;
			} catch ( error ) {
				return null; // Another origin: nothing to pick.
			}
		}

		root() {
			const doc = this.doc();
			return doc ? doc.querySelector( '.wp-site-blocks' ) || doc.body : null;
		}

		static kids( el ) {
			return [ ...el.children ].filter( ( child ) => ! CanvasPicker.IGNORED.test( child.tagName ) );
		}

		// The place of an element, or null when it is outside the page root.
		placeOf( el ) {
			const root = this.root();
			const path = [];

			for ( let node = el; node && node !== root; node = node.parentElement ) {
				if ( ! node.parentElement ) {
					return null;
				}

				path.unshift( CanvasPicker.kids( node.parentElement ).indexOf( node ) );
			}

			return root ? path : null;
		}

		elementAt( path ) {
			let el = this.root();

			for ( const index of path ) {
				el = el ? CanvasPicker.kids( el )[ index ] : null;
			}

			return el || null;
		}

		// Runs on every page load: the frame has a new document each time.
		attach() {
			const doc = this.doc();

			if ( ! doc || ! doc.head ) {
				return;
			}

			const style = doc.createElement( 'style' );
			style.textContent = CanvasPicker.STYLE;
			doc.head.append( style );

			// Capture phase, so the page's own handlers (links, menu toggles) do not run first.
			doc.addEventListener( 'mouseover', ( event ) => this.hover( event.target ), true );
			doc.documentElement.addEventListener( 'mouseleave', () => this.clearAttr( CanvasPicker.HOVER ) );
			doc.addEventListener( 'click', ( event ) => this.click( event ), true );
			doc.addEventListener( 'submit', ( event ) => event.preventDefault(), true );
			doc.addEventListener( 'keydown', ( event ) => {
				const typing = event.target.closest && event.target.closest( 'input, textarea, select, [contenteditable]' );

				if ( ( event.key === 'Delete' || event.key === 'Backspace' ) && ! typing && this.picked ) {
					event.preventDefault();
					this.onDelete();
				}
			} );

			if ( this.picked ) {
				this.mark( this.picked, false );
			}
		}

		// The row under an element, and that row's own element.
		find( target ) {
			if ( ! target || target.nodeType !== 1 ) {
				return null;
			}

			const path = this.placeOf( target );
			const hit = path ? this.resolve( path ) : null;

			if ( ! hit ) {
				return null;
			}

			const own = path.slice( 0, hit.used );
			return { key: hit.key, path: own, el: this.elementAt( own ) };
		}

		hover( target ) {
			this.clearAttr( CanvasPicker.HOVER );

			const hit = this.find( target );

			if ( hit && hit.el ) {
				hit.el.setAttribute( CanvasPicker.HOVER, '' );
			}
		}

		click( event ) {
			// Never leave the page being edited.
			if ( event.target.closest && event.target.closest( 'a[href]' ) ) {
				event.preventDefault();
			}

			const hit = this.find( event.target );

			// Not a row (header, footer): let their buttons (menu toggles) work.
			if ( ! hit ) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			this.mark( hit.path, false );
			this.onPick( hit.key );
		}

		clearAttr( name ) {
			const doc = this.doc();

			if ( doc ) {
				doc.querySelectorAll( '[' + name + ']' ).forEach( ( el ) => el.removeAttribute( name ) );
			}
		}
	}

	ds.CanvasPicker = CanvasPicker;
} )( window.DeskStudio );
