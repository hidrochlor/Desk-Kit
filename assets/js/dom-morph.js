( function ( ds ) {
	'use strict';

	// Turns one piece of a live page into a new version of it by changing only what differs:
	// text, attributes, added or removed elements. Elements that did not change stay the same
	// objects, so nothing flashes, images do not reload and the page's own listeners survive.
	// Used by the canvas to show an edit without reloading the page.
	class DomMorph {
		// Studio's own marks in the canvas (hover / selected outline). Never removed.
		static KEEP = /^data-ds-/;

		// Morphs the element `from` (live) into `to` (parsed). False when either is missing.
		static morph( from, to ) {
			if ( ! from || ! to ) {
				return false;
			}

			DomMorph.attrs( from, to );
			DomMorph.children( from, to );
			return true;
		}

		static children( from, to ) {
			const doc = from.ownerDocument;
			const want = [ ...to.childNodes ];
			let cur = from.firstChild;

			want.forEach( ( node, index ) => {
				if ( ! cur ) {
					from.appendChild( doc.importNode( node, true ) );
					return;
				}

				// The same node (same tag and class): update it.
				if ( DomMorph.same( cur, node ) ) {
					DomMorph.update( cur, node );
					cur = cur.nextSibling;
					return;
				}

				// One node was deleted here: the next live node is the wanted one.
				const after = cur.nextSibling;

				if ( after && DomMorph.same( after, node ) ) {
					cur.remove();
					DomMorph.update( after, node );
					cur = after.nextSibling;
					return;
				}

				const next = want[ index + 1 ];

				// One node was added here: the live node is the next wanted one.
				if ( next && DomMorph.same( cur, next ) ) {
					from.insertBefore( doc.importNode( node, true ), cur );
					return;
				}

				// Same tag, something else changed (e.g. its class was renamed): update it in place.
				if ( DomMorph.alike( cur, node ) ) {
					DomMorph.update( cur, node );
					cur = cur.nextSibling;
					return;
				}

				const fresh = doc.importNode( node, true );

				from.replaceChild( fresh, cur );
				cur = fresh.nextSibling;
			} );

			while ( cur ) {
				const next = cur.nextSibling;
				cur.remove();
				cur = next;
			}
		}

		static update( live, node ) {
			if ( live.nodeType !== 1 ) {
				if ( live.nodeValue !== node.nodeValue ) {
					live.nodeValue = node.nodeValue;
				}

				return;
			}

			DomMorph.attrs( live, node );

			// A script that already ran is left alone; style text is copied.
			if ( live.tagName === 'SCRIPT' ) {
				return;
			}

			if ( live.tagName === 'STYLE' ) {
				if ( live.textContent !== node.textContent ) {
					live.textContent = node.textContent;
				}

				return;
			}

			DomMorph.children( live, node );
		}

		static attrs( live, node ) {
			[ ...node.attributes ].forEach( ( attr ) => {
				if ( live.getAttribute( attr.name ) !== attr.value ) {
					live.setAttribute( attr.name, attr.value );
				}
			} );

			[ ...live.attributes ].forEach( ( attr ) => {
				if ( ! node.hasAttribute( attr.name ) && ! DomMorph.KEEP.test( attr.name ) ) {
					live.removeAttribute( attr.name );
				}
			} );
		}

		// Same kind of node (same tag for elements).
		static alike( a, b ) {
			return a.nodeType === b.nodeType && a.nodeName === b.nodeName;
		}

		// Alike and the same class: very likely the same element.
		static same( a, b ) {
			return DomMorph.alike( a, b ) && DomMorph.key( a ) === DomMorph.key( b );
		}

		static key( node ) {
			return node.nodeType === 1 ? node.getAttribute( 'class' ) || '' : '';
		}

		// WordPress prints CSS for some blocks in <style id="..."> tags (layout, spacing). Copy changed
		// ones and add new ones. Studio's own styles have no id and are left alone.
		static styles( doc, next ) {
			next.querySelectorAll( 'style[id]' ).forEach( ( style ) => {
				const live = doc.getElementById( style.id );

				if ( ! live ) {
					( style.closest( 'head' ) ? doc.head : doc.body ).append( doc.importNode( style, true ) );
				} else if ( live.textContent !== style.textContent ) {
					live.textContent = style.textContent;
				}
			} );
		}

		// True when the new page needs no script or stylesheet file the live page lacks.
		// (A new part with its own script needs a real load.)
		static sameFiles( doc, next ) {
			const files = ( d ) =>
				new Set(
					[ ...d.querySelectorAll( 'script[src], link[rel="stylesheet"][href]' ) ].map( ( el ) => {
						const url = new URL( el.getAttribute( 'src' ) || el.getAttribute( 'href' ), doc.baseURI );
						return url.origin + url.pathname;
					} )
				);
			const have = files( doc );

			return [ ...files( next ) ].every( ( file ) => have.has( file ) );
		}
	}

	ds.DomMorph = DomMorph;
} )( window.DeskStudio );
