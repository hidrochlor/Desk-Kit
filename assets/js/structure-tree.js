( function ( ds ) {
	'use strict';

	// The Structure panel: the elements of the open template or part as a collapsible tree.
	// A template-part row can be opened to show what is inside that part.
	class StructureTree {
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

		// Part files changed on disk: forget what was read and draw again.
		forgetParts() {
			this.partCache.clear();
			this.render();
		}

		// Marks the first row for this part as selected and opens the rows above it.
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
			if ( ! this.nodes.length ) {
				const empty = document.createElement( 'div' );
				empty.className = 'ds-empty';
				empty.textContent = 'Nothing to show. Open a template or a part.';
				this.container.replaceChildren( empty );
				return;
			}

			this.container.replaceChildren( ...this.nodes.map( ( node, index ) => this.row( node, String( index ), 0, '' ) ) );
		}

		// partSlug: which part file this node's line number belongs to ('' = the open file).
		row( node, key, depth, partSlug ) {
			const wrap = document.createElement( 'div' );
			const line = document.createElement( 'div' );
			const expandable = node.children.length > 0 || Boolean( node.part );
			const isOpen = this.open.has( key );

			line.className = 'ds-node' + ( this.active === key ? ' is-active' : '' ) + ( node.part ? ' is-part' : '' );
			line.style.paddingLeft = 6 + depth * 14 + 'px';

			const arrow = document.createElement( 'span' );
			arrow.className = 'ds-node__arrow' + ( expandable ? ( isOpen ? ' is-open' : '' ) : ' is-empty' );
			line.append( arrow );

			const tag = document.createElement( 'span' );
			tag.className = 'ds-node__tag';
			tag.textContent = node.part ? 'part' : '<' + node.tag + '>';
			line.append( tag );

			const label = document.createElement( 'span' );
			label.className = 'ds-node__label';
			label.textContent = node.part || node.cls || node.block;
			line.append( label );

			wrap.append( line );

			arrow.addEventListener( 'click', async ( event ) => {
				event.stopPropagation();

				if ( ! expandable ) {
					return;
				}

				if ( this.open.has( key ) ) {
					this.open.delete( key );
				} else {
					this.open.add( key );
				}

				if ( node.part && ! this.partCache.has( node.part ) ) {
					await this.fetchPart( node.part );
				}

				this.render();
			} );

			line.addEventListener( 'click', () => {
				this.active = key;
				this.onSelect( { node, partSlug } );
				this.render();
			} );

			if ( isOpen && node.part && ! this.partCache.has( node.part ) ) {
				this.partCache.set( node.part, [] );
				this.fetchPart( node.part ).then( () => this.render() );
			}

			if ( isOpen ) {
				const children = node.part ? this.partCache.get( node.part ) || [] : node.children;
				const childPart = node.part || partSlug;

				children.forEach( ( child, index ) => wrap.append( this.row( child, key + '.' + index, depth + 1, childPart ) ) );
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
