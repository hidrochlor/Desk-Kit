( function ( ds ) {
	'use strict';

	// The Structure panel: the open template as a tree, section > div > heading. Sections are
	// the top level (the <main> wrapper is not shown).
	// A part is shown as its own outer element (e.g. <section> Hero), with what is inside the
	// part file nested under it. Header and footer are left out: they open from Templates.
	//
	// Rows can be dragged: drop on the top or bottom edge of a row to put the element before or
	// after it, in the middle of a section or div to put it inside. The selected row has rename
	// and delete buttons. Keys: Delete removes, F2 (or a double click) renames, arrows move
	// through the rows and open or close them.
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

		static ICONS = {
			rename: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
			delete: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
		};

		// onSelect(select), loadPart(slug) -> text, onMove(source, target, position),
		// canMove(source, target, position) -> '' or why not, onDelete(entry), onRename(entry, value).
		constructor( container, titleEl, { onSelect, loadPart, onMove, canMove, onDelete, onRename } ) {
			this.container = container;
			this.titleEl = titleEl;
			this.onSelect = onSelect;
			this.loadPart = loadPart;
			this.onMove = onMove;
			this.canMove = canMove;
			this.onDelete = onDelete;
			this.onRename = onRename;
			this.renaming = '';
			this.open = new Set();
			this.active = '';
			this.partCache = new Map();
			this.name = '';
			this.nodes = [];
			this.byKey = new Map();
			this.timer = null;
			this.partTimer = null;
			this.dragKey = '';

			container.tabIndex = 0;
			container.setAttribute( 'role', 'tree' );
			container.setAttribute( 'aria-label', 'Page structure' );
			container.addEventListener( 'keydown', ( event ) => this.key( event ) );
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
			this.nodes = ds.BlockParser.parse( StructureTree.synced( text ) );
			this.render();
			this.loadParts( this.nodes );
		}

		// What the markers will say once saved, so a class typed in the HTML shows at once.
		static synced( text ) {
			return ds.BlockSync.apply( text, ds.BlockSync.sync( text ) );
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
			this.partTimer = window.setTimeout( () => this.updatePart( slug, text ), 250 );
		}

		updatePart( slug, text ) {
			window.clearTimeout( this.partTimer );
			this.partCache.set( slug, ds.BlockParser.parse( StructureTree.synced( text ) ) );
			this.render();
		}

		// Part files changed on disk: read them again and draw again.
		forgetParts() {
			this.partCache.clear();
			this.render();
			this.loadParts( this.nodes );
		}

		// Marks the row for this part as selected and opens the rows above it.
		highlightPart( slug ) {
			const hit = this.entries().find( ( entry ) => entry.isPart && entry.select.partSlug === slug );

			if ( hit ) {
				this.activate( hit.key );
			}
		}

		// Selects a row, opens the rows above it and scrolls it into view.
		activate( key ) {
			this.active = key;
			key.split( '.' ).slice( 0, -1 ).forEach( ( _, i, all ) => this.open.add( all.slice( 0, i + 1 ).join( '.' ) ) );
			this.render();

			const row = this.container.querySelector( '.ds-node.is-active' );

			if ( row ) {
				row.scrollIntoView( { block: 'nearest' } );
			}
		}

		// ---- Rows as data ----

		// Every row in page order, open or closed. Each entry:
		//   key, select (what clicking it does), tag, cls, isPart,
		//   file + line: where the element's own block is ('' = the template, else a part slug),
		//   inner: { file, line } of the block that holds its children, or null if it holds none.
		entries() {
			const list = [];
			const walk = ( nodes, prefix, file ) => this.items( nodes, prefix, file ).forEach( ( { key, view } ) => {
				list.push( { key, ...view.entry, select: view.select } );
				walk( view.children, key, view.childPart );
			} );

			walk( this.nodes, '', '' );
			return list;
		}

		entry( key ) {
			return this.entries().find( ( item ) => item.key === key ) || null;
		}

		selectedEntry() {
			return this.active ? this.entry( this.active ) : null;
		}

		// The top-level row (a section of the page) that holds this row.
		topEntry( key ) {
			const all = this.entries();
			let best = null;

			all.forEach( ( item ) => {
				if ( ( key === item.key || key.startsWith( item.key + '.' ) ) && ( ! best || item.key.length < best.key.length ) ) {
					best = item;
				}
			} );

			return best;
		}

		// The classes a row can be found by (for click-to-select on the canvas).
		classes() {
			return new Set( this.entries().map( ( item ) => item.select.cls ).filter( Boolean ) );
		}

		// Which copy of its class a row is: the 2nd .card__title is 1. Also how many there are.
		copyOf( key, cls ) {
			const same = this.entries().filter( ( item ) => item.select.cls === cls );
			return { index: Math.max( 0, same.findIndex( ( item ) => item.key === key ) ), count: same.length };
		}

		// Canvas click: select the row for this copy of a class. Returns what the row selects, or null.
		selectClass( cls, index ) {
			const same = this.entries().filter( ( item ) => item.select.cls === cls );
			const i = Math.min( index, same.length - 1 );

			if ( i < 0 ) {
				return null;
			}

			this.activate( same[ i ].key );
			return { ...same[ i ].select, index: i, count: same.length };
		}

		// After an insert or move: select the element whose block starts on this line of this file.
		// line 0 clears the selection. Returns what the row selects, or null.
		selectAt( file, line ) {
			const hit = line ? this.entries().find( ( item ) => item.file === file && item.line === line ) : null;

			if ( ! hit ) {
				this.active = '';
				this.render();
				return null;
			}

			this.activate( hit.key );
			return { ...hit.select, ...this.copyOf( hit.key, hit.select.cls ) };
		}

		clear() {
			this.name = '';
			this.nodes = [];
			this.titleEl.textContent = 'Structure';
			this.container.replaceChildren();
		}

		// ---- Drawing ----

		render() {
			this.byKey = new Map( this.entries().map( ( item ) => [ item.key, item ] ) );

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

		// The nodes that get a row, with their keys. Keys use the position in the full list, so
		// hiding rows does not change which rows are open. Header and footer are left out; a page
		// wrapper such as <main> is skipped and its sections are shown in its place.
		items( nodes, prefix, file ) {
			return nodes.flatMap( ( node, index ) => {
				const key = prefix === '' ? String( index ) : prefix + '.' + index;

				if ( StructureTree.HIDDEN_PARTS.includes( node.part ) ) {
					return [];
				}

				if ( ! node.part && StructureTree.SKIPPED_TAGS.includes( node.tag ) ) {
					return this.items( node.children, key, file );
				}

				return [ { key, view: this.describe( node, file ) } ];
			} );
		}

		rows( nodes, prefix, depth, file ) {
			return this.items( nodes, prefix, file ).map( ( { key, view } ) => this.row( view, key, depth ) );
		}

		// What a row shows and selects. file: the file this node's block is in.
		// A part row stands for the outer element of its part file.
		describe( node, file ) {
			const holds = ( block ) => ds.BlockParser.CONTAINERS.includes( block.block );

			if ( ! node.part ) {
				return {
					tag: node.tag,
					label: StructureTree.label( node ),
					children: node.children,
					select: { line: node.line, htmlLine: node.htmlLine, cls: node.cls, partSlug: file },
					childPart: file,
					entry: { file, line: node.line, inner: holds( node ) ? { file, line: node.line } : null, tag: node.tag, cls: node.cls, isPart: false },
				};
			}

			const inside = this.partCache.get( node.part ) || [];
			const outer = inside.length === 1 ? inside[ 0 ] : null;
			const tag = outer ? outer.tag : node.tag;
			const cls = outer ? outer.cls : node.part;

			return {
				tag,
				label: StructureTree.words( node.part ),
				children: outer ? outer.children : inside,
				select: { line: outer ? outer.line : 1, htmlLine: outer ? outer.htmlLine : 1, cls, partSlug: node.part },
				childPart: node.part,
				isPart: true,
				entry: { file, line: node.line, inner: outer && holds( outer ) ? { file: node.part, line: outer.line } : null, tag, cls, isPart: true },
			};
		}

		row( view, key, depth ) {
			const wrap = document.createElement( 'div' );
			const line = document.createElement( 'div' );
			const expandable = view.children.length > 0;
			const isOpen = this.open.has( key );

			wrap.setAttribute( 'role', 'none' );
			line.className = 'ds-node' + ( this.active === key ? ' is-active' : '' ) + ( view.isPart ? ' is-part' : '' );
			line.dataset.key = key;
			line.draggable = true;
			line.setAttribute( 'role', 'treeitem' );
			line.setAttribute( 'aria-selected', String( this.active === key ) );

			if ( expandable ) {
				line.setAttribute( 'aria-expanded', String( isOpen ) );
			}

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
				this.toggle( key, ! this.open.has( key ) );
			} );

			if ( this.renaming === key ) {
				label.replaceWith( this.renameBox( key ) );
			}

			if ( this.active === key && this.renaming !== key ) {
				line.append( this.controls( key ) );
			}

			line.addEventListener( 'click', () => this.choose( key ) );
			label.addEventListener( 'dblclick', ( event ) => {
				event.stopPropagation();
				this.startRename( key );
			} );
			this.bindDrag( line, key );

			if ( isOpen ) {
				wrap.append( ...this.rows( view.children, key, depth + 1, view.childPart ) );
			}

			return wrap;
		}

		toggle( key, open ) {
			const row = this.container.querySelector( '[data-key="' + key + '"]' );

			if ( ! row || row.getAttribute( 'aria-expanded' ) === null ) {
				return;
			}

			if ( open ) {
				this.open.add( key );
			} else {
				this.open.delete( key );
			}

			this.render();
		}

		choose( key ) {
			const item = this.byKey.get( key );

			if ( ! item ) {
				return;
			}

			this.active = key;
			this.render();
			this.container.focus( { preventScroll: true } );
			this.onSelect( { ...item.select, ...this.copyOf( key, item.select.cls ) } );
		}

		// ---- Controls on the selected row ----

		controls( key ) {
			const item = this.byKey.get( key );
			const box = document.createElement( 'span' );
			const button = ( name, title, run, enabled = true ) => {
				const el = document.createElement( 'button' );

				el.type = 'button';
				el.className = 'ds-node__btn';
				el.title = title;
				el.setAttribute( 'aria-label', title );
				el.disabled = ! enabled;
				el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + StructureTree.ICONS[ name ] + '</svg>';
				el.addEventListener( 'click', ( event ) => {
					event.stopPropagation();
					run();
				} );
				box.append( el );
			};

			box.className = 'ds-node__tools';
			button( 'rename', item && ( item.isPart || item.cls ) ? 'Rename (F2)' : 'Give it a class in the HTML first', () => this.startRename( key ), Boolean( item && ( item.isPart || item.cls ) ) );
			button( 'delete', 'Delete (Del)', () => this.onDelete( item ) );
			return box;
		}

		startRename( key ) {
			const item = this.byKey.get( key );

			if ( ! item || ! ( item.isPart || item.cls ) ) {
				return;
			}

			this.active = key;
			this.renaming = key;
			this.render();

			const input = this.container.querySelector( '.ds-node__rename' );

			if ( input ) {
				input.focus();
				input.select();
			}
		}

		// Enter or leaving the box saves, Esc cancels.
		renameBox( key ) {
			const item = this.byKey.get( key );
			const input = document.createElement( 'input' );
			let done = false;
			const finish = ( save ) => {
				if ( done ) {
					return;
				}

				done = true;
				this.renaming = '';
				this.render();
				this.container.focus( { preventScroll: true } );

				if ( save && input.value.trim() && input.value.trim() !== input.defaultValue ) {
					this.onRename( item, input.value.trim() );
				}
			};

			input.className = 'ds-node__rename';
			input.value = ds.BlockActions.renameValue( item );
			input.defaultValue = input.value;
			input.spellcheck = false;
			input.setAttribute( 'aria-label', item.isPart ? 'Part name' : 'Class name' );
			input.title = item.isPart ? 'Renames the part: its files, classes and where pages use it' : 'Renames this class (every copy) in the HTML and its styles';
			input.addEventListener( 'click', ( event ) => event.stopPropagation() );
			input.addEventListener( 'keydown', ( event ) => {
				event.stopPropagation();

				if ( event.key === 'Enter' ) {
					event.preventDefault();
					finish( true );
				} else if ( event.key === 'Escape' ) {
					event.preventDefault();
					finish( false );
				}
			} );
			input.addEventListener( 'blur', () => finish( true ) );
			return input;
		}

		// ---- Keyboard ----

		key( event ) {
			if ( event.target !== this.container ) {
				return;
			}

			const rows = [ ...this.container.querySelectorAll( '.ds-node' ) ];
			const at = rows.findIndex( ( row ) => row.dataset.key === this.active );
			const go = ( i ) => rows[ i ] && this.choose( rows[ i ].dataset.key );

			switch ( event.key ) {
				case 'ArrowDown':
					go( at < 0 ? 0 : at + 1 );
					break;
				case 'ArrowUp':
					go( at < 0 ? 0 : at - 1 );
					break;
				case 'ArrowRight':
					this.toggle( this.active, true );
					break;
				case 'ArrowLeft':
					this.toggle( this.active, false );
					break;
				case 'F2':
					this.startRename( this.active );
					break;
				case 'Delete':
				case 'Backspace':
					if ( this.active ) {
						this.onDelete( this.byKey.get( this.active ) );
					}
					break;
				default:
					return;
			}

			event.preventDefault();
		}

		// ---- Drag and drop ----

		bindDrag( line, key ) {
			line.addEventListener( 'dragstart', ( event ) => {
				this.dragKey = key;
				event.dataTransfer.effectAllowed = 'move';
				event.dataTransfer.setData( 'text/plain', key );
				line.classList.add( 'is-dragging' );
			} );

			line.addEventListener( 'dragend', () => {
				this.dragKey = '';
				this.clearDrop( true );
			} );

			line.addEventListener( 'dragover', ( event ) => {
				if ( ! this.dragKey ) {
					return;
				}

				const position = this.dropPosition( line, key, event );
				const problem = this.canMove( this.byKey.get( this.dragKey ), this.byKey.get( key ), position );

				this.clearDrop();

				if ( problem ) {
					line.classList.add( 'is-drop-no' );
					line.title = problem;
					event.dataTransfer.dropEffect = 'none';
					return;
				}

				event.preventDefault();
				event.dataTransfer.dropEffect = 'move';
				line.classList.add( 'is-drop-' + position );
			} );

			line.addEventListener( 'dragleave', () => line.classList.remove( 'is-drop-before', 'is-drop-after', 'is-drop-inside', 'is-drop-no' ) );

			line.addEventListener( 'drop', ( event ) => {
				event.preventDefault();

				const source = this.byKey.get( this.dragKey );
				const position = this.dropPosition( line, key, event );

				this.dragKey = '';
				this.clearDrop( true );
				this.onMove( source, this.byKey.get( key ), position );
			} );
		}

		// Top quarter: before. Bottom quarter: after. Middle of a section or div: inside.
		dropPosition( line, key, event ) {
			const box = line.getBoundingClientRect();
			const y = ( event.clientY - box.top ) / box.height;
			const target = this.byKey.get( key );

			if ( target && target.inner && y > 0.25 && y < 0.75 ) {
				return 'inside';
			}

			return y < 0.5 ? 'before' : 'after';
		}

		// done: the drag is over, so the dragged row stops being dimmed too.
		clearDrop( done = false ) {
			this.container.querySelectorAll( '.ds-node' ).forEach( ( row ) => {
				const item = this.byKey.get( row.dataset.key );

				row.classList.remove( 'is-drop-before', 'is-drop-after', 'is-drop-inside', 'is-drop-no' );
				row.classList.toggle( 'is-dragging', ! done && row.dataset.key === this.dragKey );
				row.title = item && item.select.cls ? '.' + item.select.cls : '';
			} );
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
