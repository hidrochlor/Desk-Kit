( function ( ds ) {
	'use strict';

	// The Structure panel: the open template as a tree, section > div > heading. Sections are
	// the top level (the <main> wrapper is not shown).
	// A part is shown as its own outer element (e.g. <section> Hero), with what is inside the
	// part file nested under it. Header and footer are left out: they open from Templates.
	class StructureTree {
		static HIDDEN_PARTS = [ 'header', 'footer' ];
		static SKIPPED_TAGS = [ 'main' ];

		// "hero__title" -> "Title", "site__main" -> "Main", "cards" -> "Cards", "post-title" -> "Post Title".
		static label( node ) {
			const name = node.cls ? node.cls.split( '__' ).pop().replace( /--.*$/, '' ) : node.block;
			return StructureTree.words( name );
		}

		static words( name ) {
			return String( name )
				.split( /[-_\s]+/ )
				.filter( Boolean )
				.map( ( word ) => word.charAt( 0 ).toUpperCase() + word.slice( 1 ) )
				.join( ' ' );
		}

		constructor( container, titleEl, { onSelect, loadPart } ) {
			this.container = container;
			this.titleEl = titleEl;
			this.onSelect = onSelect;
			this.loadPart = loadPart;
			this.open = new Set();
			this.active = '';
			this.partCache = new Map();
			this.name = '';
			this.nodes = [];
			this.timer = null;
			this.partTimer = null;
		}

		// Sets the page shown: the markup of the open template. Collapsed until the user opens rows.
		setTemplate( text, name ) {
			if ( this.name !== name ) {
				this.open.clear();
				this.partCache.clear();
				this.active = '';
				this.name = name;
			}

			this.titleEl.textContent = name ? 'Structure: ' + name : 'Structure';
			this.nodes = ds.BlockParser.parse( text );
			this.render();
			this.loadParts( this.nodes );
		}

		// A part row needs its file to know its outer tag. Read every part the page uses, then redraw.
		async loadParts( nodes ) {
			const slugs = new Set();
			const collect = ( list ) => list.forEach( ( node ) => {
				if ( node.part && ! StructureTree.HIDDEN_PARTS.includes( node.part ) && ! this.partCache.has( node.part ) ) {
					slugs.add( node.part );
				}

				collect( node.children );
			} );

			collect( nodes );

			if ( ! slugs.size ) {
				return;
			}

			await Promise.all( [ ...slugs ].map( ( slug ) => this.fetchPart( slug ) ) );
			this.render();
		}

		// While typing: redraw a moment after the last key.
		showSoon( text, name ) {
			window.clearTimeout( this.timer );
			this.timer = window.setTimeout( () => this.setTemplate( text, name ), 250 );
		}

		// A part is being typed in: use its new markup for the rows under that part.
		updatePartSoon( slug, text ) {
			window.clearTimeout( this.partTimer );
			this.partTimer = window.setTimeout( () => {
				this.partCache.set( slug, ds.BlockParser.parse( text ) );
				this.render();
			}, 250 );
		}

		// Part files changed on disk: read them again and draw again.
		forgetParts() {
			this.partCache.clear();
			this.render();
			this.loadParts( this.nodes );
		}

		// Marks the row for this part as selected and opens the rows above it.
		highlightPart( slug ) {
			const find = ( nodes, prefix ) => {
				for ( let i = 0; i < nodes.length; i++ ) {
					const key = prefix === '' ? String( i ) : prefix + '.' + i;

					if ( nodes[ i ].part === slug ) {
						return key;
					}

					const inside = find( nodes[ i ].children, key );

					if ( inside ) {
						return inside;
					}
				}

				return '';
			};
			const key = find( this.nodes, '' );

			if ( ! key ) {
				return;
			}

			this.active = key;
			key.split( '.' ).slice( 0, -1 ).forEach( ( _, i, all ) => this.open.add( all.slice( 0, i + 1 ).join( '.' ) ) );
			this.render();
		}

		clear() {
			this.name = '';
			this.nodes = [];
			this.titleEl.textContent = 'Structure';
			this.container.replaceChildren();
		}

		render() {
			const rows = this.rows( this.nodes, '', 0, '' );

			if ( ! rows.length ) {
				const empty = document.createElement( 'div' );
				empty.className = 'ds-empty';
				empty.textContent = 'Nothing to show. Open a template.';
				this.container.replaceChildren( empty );
				return;
			}

			this.container.replaceChildren( ...rows );
		}

		// Rows for a list of nodes. Keys use the position in the full list, so hiding rows does
		// not change which rows are open. Header and footer are left out; a page wrapper such as
		// <main> is skipped and its sections are shown in its place.
		rows( nodes, prefix, depth, partSlug ) {
			return nodes.flatMap( ( node, index ) => {
				const key = prefix === '' ? String( index ) : prefix + '.' + index;

				if ( StructureTree.HIDDEN_PARTS.includes( node.part ) ) {
					return [];
				}

				if ( ! node.part && StructureTree.SKIPPED_TAGS.includes( node.tag ) ) {
					return this.rows( node.children, key, depth, partSlug );
				}

				return [ this.row( node, key, depth, partSlug ) ];
			} );
		}

		// What a row shows and selects. A part row stands for the outer element of its file.
		describe( node, partSlug ) {
			if ( ! node.part ) {
				return {
					tag: node.tag,
					label: StructureTree.label( node ),
					children: node.children,
					select: { line: node.line, cls: node.cls, partSlug },
					childPart: partSlug,
				};
			}

			const inside = this.partCache.get( node.part ) || [];
			const outer = inside.length === 1 ? inside[ 0 ] : null;

			return {
				tag: outer ? outer.tag : node.tag,
				label: StructureTree.words( node.part ),
				children: outer ? outer.children : inside,
				select: { line: outer ? outer.line : 1, cls: outer ? outer.cls : node.part, partSlug: node.part },
				childPart: node.part,
				isPart: true,
			};
		}

		// partSlug: which part file this node's line number belongs to ('' = the open template).
		row( node, key, depth, partSlug ) {
			const view = this.describe( node, partSlug );
			const wrap = document.createElement( 'div' );
			const line = document.createElement( 'div' );
			const expandable = view.children.length > 0;
			const isOpen = this.open.has( key );

			line.className = 'ds-node' + ( this.active === key ? ' is-active' : '' ) + ( view.isPart ? ' is-part' : '' );
			line.style.paddingLeft = 6 + depth * 14 + 'px';
			line.title = view.select.cls ? '.' + view.select.cls : '';

			const arrow = document.createElement( 'span' );
			arrow.className = 'ds-node__arrow' + ( expandable ? ( isOpen ? ' is-open' : '' ) : ' is-empty' );
			line.append( arrow );

			const tag = document.createElement( 'span' );
			tag.className = 'ds-node__tag';
			tag.textContent = '<' + view.tag + '>';
			line.append( tag );

			const label = document.createElement( 'span' );
			label.className = 'ds-node__label';
			label.textContent = view.label;
			line.append( label );

			wrap.append( line );

			arrow.addEventListener( 'click', ( event ) => {
				event.stopPropagation();

				if ( ! expandable ) {
					return;
				}

				if ( this.open.has( key ) ) {
					this.open.delete( key );
				} else {
					this.open.add( key );
				}

				this.render();
			} );

			line.addEventListener( 'click', () => {
				this.active = key;
				this.onSelect( view.select );
				this.render();
			} );

			if ( isOpen ) {
				wrap.append( ...this.rows( view.children, key, depth + 1, view.childPart ) );
			}

			return wrap;
		}

		async fetchPart( slug ) {
			try {
				this.partCache.set( slug, ds.BlockParser.parse( await this.loadPart( slug ) ) );
			} catch ( error ) {
				this.partCache.set( slug, [] );
			}
		}
	}

	ds.StructureTree = StructureTree;
} )( window.DeskStudio );
