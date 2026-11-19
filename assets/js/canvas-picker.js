( function ( ds ) {
	'use strict';

	// Click-to-select on the canvas, always on. The element under the mouse gets a dashed outline
	// and a click selects it. The canvas never follows links (that would leave the template being
	// edited). The selected element keeps a solid outline, also after the canvas reloads.
	// An element is known by its BEM class and which copy it is on the page (the 2nd .card__title),
	// because that is how the Structure panel can find the same element in the markup.
	class CanvasPicker {
		static HOVER = 'data-ds-hover';
		static PICKED = 'data-ds-picked';

		// Header and footer are not in the Structure panel, so nothing there is selected. Their
		// buttons (menu toggles) still work; only their links are stopped.
		static SKIP = 'header.wp-block-template-part, footer.wp-block-template-part';

		static STYLE =
			'[data-ds-hover]{outline:1px dashed #8b6cf0!important;outline-offset:-1px}' +
			'[data-ds-picked]{outline:2px solid #8b6cf0!important;outline-offset:-2px}' +
			'main,main *{cursor:default!important}';

		// known(): the set of classes the Structure panel can select.
		// onPick({ cls, index }): an element was clicked.
		constructor( frame, { known, onPick } ) {
			this.frame = frame;
			this.known = known;
			this.onPick = onPick;
			this.picked = null; // { cls, index }

			frame.addEventListener( 'load', () => this.attach() );
		}

		// Outlines a copy of a class, e.g. after a Structure row was clicked.
		mark( cls, index, scroll = true ) {
			this.picked = cls ? { cls, index } : null;
			this.clearAttr( CanvasPicker.PICKED );

			const el = cls ? this.copy( cls, index ) : null;

			if ( ! el ) {
				return;
			}

			el.setAttribute( CanvasPicker.PICKED, '' );

			if ( scroll ) {
				el.scrollIntoView( { block: 'nearest', behavior: 'smooth' } );
			}
		}

		clear() {
			this.mark( '' );
		}

		// ---- Inside the frame ----

		doc() {
			try {
				return this.frame.contentDocument && this.frame.contentDocument.documentElement ? this.frame.contentDocument : null;
			} catch ( error ) {
				return null; // Another origin: nothing to pick.
			}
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

			if ( this.picked ) {
				this.mark( this.picked.cls, this.picked.index, false );
			}
		}

		hover( target ) {
			this.clearAttr( CanvasPicker.HOVER );

			const hit = this.find( target );

			if ( hit ) {
				hit.el.setAttribute( CanvasPicker.HOVER, '' );
			}
		}

		click( event ) {
			if ( this.skipped( event.target ) ) {
				if ( event.target.closest( 'a[href]' ) ) {
					event.preventDefault();
				}

				return;
			}

			// Inside the page nothing follows a link or submits a form.
			event.preventDefault();
			event.stopPropagation();

			const hit = this.find( event.target );

			if ( ! hit ) {
				return;
			}

			const index = this.copies( hit.cls ).indexOf( hit.el );

			this.mark( hit.cls, index, false );
			this.onPick( { cls: hit.cls, index } );
		}

		// The nearest element, from the clicked one upwards, with a class the Structure panel knows.
		find( target ) {
			if ( ! target || target.nodeType !== 1 || this.skipped( target ) ) {
				return null;
			}

			const known = this.known();

			for ( let el = target; el && el !== el.ownerDocument.body; el = el.parentElement ) {
				const cls = [ ...el.classList ].find( ( name ) => known.has( name ) );

				if ( cls ) {
					return { el, cls };
				}
			}

			return null;
		}

		skipped( el ) {
			return Boolean( el && el.closest && el.closest( CanvasPicker.SKIP ) );
		}

		// Every copy of a class on the page, in page order, leaving out header and footer.
		copies( cls ) {
			const doc = this.doc();

			if ( ! doc ) {
				return [];
			}

			return [ ...doc.querySelectorAll( '.' + CSS.escape( cls ) ) ].filter( ( el ) => ! this.skipped( el ) );
		}

		// A loop can show more copies than the markup has, so a high index falls back to the last one.
		copy( cls, index ) {
			const list = this.copies( cls );
			return list[ Math.max( 0, Math.min( index, list.length - 1 ) ) ] || null;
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
