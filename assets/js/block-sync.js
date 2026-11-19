( function ( ds ) {
	'use strict';

	// Keeps the hidden block markers in step with the HTML you can see.
	// - sync: a class, tag or heading level changed in the HTML is copied into the marker
	//   (the Structure panel and WordPress read the marker). Never changes line numbers.
	// - tidy: a block whose HTML was deleted (markers with nothing between them) is removed.
	// Both return a list of edits { from, to, text } in text order; apply them back to front.
	class BlockSync {
		// Classes WordPress adds itself. They do not belong in the marker's className.
		static GENERATED = /^(wp-block-|wp-element-|is-layout-|has-|align(wide|full|left|right|center)$|is-content-justification-)/;

		// Blocks whose HTML is plain content: once that is gone, the block is gone.
		static LEAVES = [ 'paragraph', 'heading', 'image', 'list-item', 'button', 'quote', 'list' ];

		static sync( text ) {
			const edits = [];

			BlockSync.walk( ds.BlockParser.parse( text ), ( node ) => {
				if ( node.selfClosing ) {
					return;
				}

				const html = text.slice( node.openEnd ).match( /^\s*<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/ );

				if ( ! html ) {
					return; // Dynamic blocks and wrappers without their own element.
				}

				const attrs = BlockSync.attrsFor( node, html[ 1 ].toLowerCase(), BlockSync.classOf( html[ 2 ] ) );

				if ( attrs ) {
					edits.push( { from: node.start, to: node.openEnd, text: BlockSync.marker( node.name, attrs, false ) } );
				}
			} );

			return edits;
		}

		static tidy( text ) {
			const edits = [];

			BlockSync.walk( ds.BlockParser.parse( text ), ( node ) => {
				if ( ! node.selfClosing && BlockSync.LEAVES.includes( node.block ) && text.slice( node.openEnd, node.closeStart ).trim() === '' ) {
					edits.push( BlockSync.removal( text, node ) );
					return false; // Nothing inside to look at.
				}

				return true;
			} );

			return edits;
		}

		// The text to cut for a whole block, with one of the blank-line gaps beside it.
		static removal( text, node ) {
			const after = text.slice( node.end ).match( /^\s*/ )[ 0 ];
			const before = text.slice( 0, node.start ).match( /\s*$/ )[ 0 ];

			if ( after && text.slice( node.end + after.length ).startsWith( '<!-- wp:' ) ) {
				return { from: node.start, to: node.end + after.length, text: '' };
			}

			return { from: node.start - before.length, to: node.end, text: '' };
		}

		// Applies edits to a string.
		static apply( text, edits ) {
			return [ ...edits ].sort( ( a, b ) => b.from - a.from ).reduce( ( out, edit ) => out.slice( 0, edit.from ) + edit.text + out.slice( edit.to ), text );
		}

		// visit(node) may return false to skip the node's children.
		static walk( nodes, visit ) {
			nodes.forEach( ( node ) => {
				if ( visit( node ) !== false ) {
					BlockSync.walk( node.children, visit );
				}
			} );
		}

		static classOf( attrText ) {
			const match = attrText.match( /(?:^|\s)class\s*=\s*("([^"]*)"|'([^']*)')/ );
			const value = match ? match[ 2 ] || match[ 3 ] || '' : '';

			return value.split( /\s+/ ).filter( ( name ) => name && ! BlockSync.GENERATED.test( name ) ).join( ' ' );
		}

		// The marker's new attributes, or null when nothing changed.
		static attrsFor( node, tag, className ) {
			const attrs = { ...node.attrs };
			let changed = false;
			const set = ( key, value, fallback ) => {
				const current = attrs[ key ] === undefined ? fallback : attrs[ key ];

				if ( current === value ) {
					return;
				}

				changed = true;

				if ( value === fallback ) {
					delete attrs[ key ];
				} else {
					attrs[ key ] = value;
				}
			};

			set( 'className', className, '' );

			if ( node.block === 'group' && /^(div|section|article|aside|header|footer|main|nav)$/.test( tag ) ) {
				set( 'tagName', tag, 'div' );
			}

			if ( node.block === 'heading' && /^h[1-6]$/.test( tag ) ) {
				set( 'level', Number( tag.charAt( 1 ) ), 2 );
			}

			return changed ? attrs : null;
		}

		static marker( name, attrs, selfClosing ) {
			const json = Object.keys( attrs ).length ? ' ' + JSON.stringify( attrs ).replace( /--/g, '\\u002d\\u002d' ).replace( /</g, '\\u003c' ).replace( />/g, '\\u003e' ) : '';
			return '<!-- wp:' + name.replace( /^core\//, '' ) + json + ' ' + ( selfClosing ? '/' : '' ) + '-->';
		}
	}

	ds.BlockSync = BlockSync;
} )( window.DeskStudio );
