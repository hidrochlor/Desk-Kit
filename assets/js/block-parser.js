( function ( ds ) {
	'use strict';

	// Reads WordPress block markup (<!-- wp:group --> ... <!-- /wp:group -->) into a tree,
	// so the Structure panel can show section > div > heading and so on.
	// Each node also knows where it sits in the text, so Studio can insert, move and delete blocks:
	//   start      the opening marker        openEnd     just after the opening marker
	//   closeStart the closing marker        end         just after the closing marker
	// (a self-closing block has openEnd = closeStart = end).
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

		// Blocks that hold other blocks freely (a new heading can go inside them).
		static CONTAINERS = [ 'group', 'column', 'cover' ];

		// A loop's post template: the blocks that repeat once per post (inside the query).
		static itemOf( loop ) {
			return loop.children.find( ( child ) => child.block === 'post-template' ) || null;
		}

		// Every block marker in the text, in order.
		static tokens( text ) {
			const pattern = new RegExp( BlockParser.TOKEN.source, 'g' );
			const list = [];
			let match;

			while ( ( match = pattern.exec( text ) ) !== null ) {
				list.push( {
					start: match.index,
					end: match.index + match[ 0 ].length,
					closing: Boolean( match[ 1 ] ),
					selfClosing: Boolean( match[ 4 ] ),
					name: match[ 2 ],
					rawAttrs: match[ 3 ],
				} );
			}

			return list;
		}

		static parse( text ) {
			const root = { children: [] };
			const stack = [ root ];
			const lines = new LineCounter( text );

			BlockParser.tokens( text ).forEach( ( token ) => {
				if ( token.closing ) {
					if ( stack.length > 1 ) {
						const node = stack.pop();
						node.closeStart = token.start;
						node.end = token.end;
					}

					return;
				}

				const node = BlockParser.node( token, lines.at( token.start ) );
				node.htmlLine = lines.at( BlockParser.htmlStart( text, token.end ) );
				stack[ stack.length - 1 ].children.push( node );

				if ( ! token.selfClosing ) {
					stack.push( node );
				}
			} );

			// Unclosed blocks (while typing) end where the text ends.
			stack.slice( 1 ).forEach( ( node ) => {
				node.closeStart = text.length;
				node.end = text.length;
			} );

			return root.children;
		}

		// Where the block's own HTML starts: the first thing after the marker that is not space.
		static htmlStart( text, from ) {
			const rest = text.slice( from ).search( /\S/ );
			return rest < 0 ? from : from + rest;
		}

		static attrs( rawAttrs ) {
			try {
				const value = rawAttrs ? JSON.parse( rawAttrs ) : {};
				return value && typeof value === 'object' ? value : {};
			} catch ( error ) {
				return {};
			}
		}

		static node( token, line ) {
			const attrs = BlockParser.attrs( token.rawAttrs );
			const block = token.name.replace( /^core\//, '' );
			let tag = attrs.tagName || BlockParser.TAGS[ block ] || 'div';

			if ( block === 'heading' ) {
				tag = 'h' + ( attrs.level || 2 );
			}

			const classes = String( attrs.className || '' ).split( /\s+/ ).filter( Boolean );

			return {
				name: token.name,
				block,
				attrs,
				// The name given in Structure (WordPress's own block name, "metadata.name"). Not in the HTML.
				label: attrs.metadata && typeof attrs.metadata.name === 'string' ? attrs.metadata.name : '',
				tag,
				cls: classes[ 0 ] || '',
				line,
				part: block === 'template-part' ? attrs.slug || '' : '',
				// A copy of a component (desk/component): the component's name.
				component: block === 'desk/component' ? String( attrs.name || '' ) : '',
				// A loop (core/query): repeats its post template once per post.
				loop: block === 'query',
				children: [],
				start: token.start,
				openEnd: token.end,
				closeStart: token.end,
				end: token.end,
				selfClosing: token.selfClosing,
			};
		}

		// The first node (depth first) that starts on this line.
		static findLine( nodes, line ) {
			for ( const node of nodes ) {
				if ( node.line === line ) {
					return node;
				}

				const inside = BlockParser.findLine( node.children, line );

				if ( inside ) {
					return inside;
				}
			}

			return null;
		}

		// The node holding this one, or null at the top.
		static parentOf( nodes, target, parent = null ) {
			for ( const node of nodes ) {
				if ( node === target ) {
					return parent;
				}

				const found = BlockParser.parentOf( node.children, target, node );

				if ( found !== undefined ) {
					return found;
				}
			}

			return undefined;
		}
	}

	// Line numbers for text positions, counted once.
	class LineCounter {
		constructor( text ) {
			this.starts = [ 0 ];

			for ( let i = 0; i < text.length; i++ ) {
				if ( text.charCodeAt( i ) === 10 ) {
					this.starts.push( i + 1 );
				}
			}
		}

		// 1-based line of a position.
		at( offset ) {
			let low = 0;
			let high = this.starts.length - 1;

			while ( low < high ) {
				const mid = ( low + high + 1 ) >> 1;

				if ( this.starts[ mid ] <= offset ) {
					low = mid;
				} else {
					high = mid - 1;
				}
			}

			return low + 1;
		}
	}

	ds.BlockParser = BlockParser;
	ds.LineCounter = LineCounter;
} )( window.DeskStudio );
