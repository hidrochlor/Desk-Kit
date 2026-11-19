( function ( ds ) {
	'use strict';

	// Reads WordPress block markup (<!-- wp:group --> ... <!-- /wp:group -->) into a tree,
	// so the Structure panel can show section > div > heading and so on.
	class BlockParser {
		static TOKEN = /<!--\s+(\/)?wp:([a-z0-9/-]+)\s*([\s\S]*?)\s*(\/)?-->/g;

		static TAGS = {
			group: 'div',
			columns: 'div',
			column: 'div',
			buttons: 'div',
			button: 'a',
			cover: 'div',
			spacer: 'div',
			image: 'figure',
			list: 'ul',
			'list-item': 'li',
			paragraph: 'p',
			quote: 'blockquote',
			separator: 'hr',
			navigation: 'nav',
			'site-title': 'h1',
			'post-title': 'h1',
			'post-content': 'div',
			query: 'div',
			'post-template': 'ul',
			'template-part': 'div',
		};

		static parse( text ) {
			const root = { children: [] };
			const stack = [ root ];
			const pattern = new RegExp( BlockParser.TOKEN.source, 'g' );
			let match;

			while ( ( match = pattern.exec( text ) ) !== null ) {
				const closing = Boolean( match[ 1 ] );
				const selfClosing = Boolean( match[ 4 ] );

				if ( closing ) {
					if ( stack.length > 1 ) {
						stack.pop();
					}

					continue;
				}

				const node = BlockParser.node( match[ 2 ], match[ 3 ], text.slice( 0, match.index ).split( '\n' ).length );
				stack[ stack.length - 1 ].children.push( node );

				if ( ! selfClosing ) {
					stack.push( node );
				}
			}

			return root.children;
		}

		static node( name, rawAttrs, line ) {
			let attrs = {};

			try {
				attrs = rawAttrs ? JSON.parse( rawAttrs ) : {};
			} catch ( error ) {
				attrs = {};
			}

			const block = name.replace( /^core\//, '' );
			let tag = attrs.tagName || BlockParser.TAGS[ block ] || 'div';

			if ( block === 'heading' ) {
				tag = 'h' + ( attrs.level || 2 );
			}

			const classes = String( attrs.className || '' ).split( /\s+/ ).filter( Boolean );

			return {
				block,
				tag,
				cls: classes[ 0 ] || '',
				line,
				part: block === 'template-part' ? attrs.slug || '' : '',
				children: [],
			};
		}
	}

	ds.BlockParser = BlockParser;
} )( window.DeskStudio );
