( function ( ds ) {
	'use strict';

	// The Structure panel: the open template as a tree, section > div > heading. Sections are
	// the top level (the <main> wrapper is not shown).
	// A part is shown as its own outer element (e.g. <section> Hero), with what is inside the
	// part file nested under it. Header and footer are left out: they open from Templates.
	//
	// A row reads its name (given here, stored as WordPress's block name, not in the HTML), else
	// its BEM class, else what it is (Div, Heading, Paragraph). Its class is shown dimmed.
	// The selected row has buttons: Name, Class, Auto-BEM (sections), Add to chat, Delete.
	// Rows can be dragged: top or bottom edge = before or after, middle of a section or div = inside.
	// Keys: F2 names, Delete removes, arrows move through the rows and open or close them.
	class StructureTree {
		static HIDDEN_PARTS = [ 'header', 'footer' ];
		static SKIPPED_TAGS = [ 'main' ];

		static ICONS = {
			name: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
			class: '<path d="M10 4L7 20M17 4l-3 16M5 9h15M4 15h15"/>',
			bem: '<path d="M5 19L15 9M14 4v3M14 11v3M10 7.5h-3M21 7.5h-3M17 5l2-2M17 10l2 2"/>',
			delete: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
			chat: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M12 8v5M9.5 10.5h5"/>',
		};

		static TYPES = { paragraph: 'Paragraph', heading: 'Heading', image: 'Image', list: 'List', 'list-item': 'Item', quote: 'Quote', buttons: 'Buttons', button: 'Button' };

		// Name, else "hero__title" -> "Title", else what it is: "Div", "Section", "Heading".
		static label( node ) {
			if ( node.label ) {
				return node.label;
			}

			if ( node.cls ) {
				return StructureTree.words( node.cls.split( '__' ).pop().replace( /--.*$/, '' ) );
			}

			if ( node.block === 'group' ) {
				return StructureTree.words( node.tag );
			}

			return StructureTree.TYPES[ node.block ] || StructureTree.words( node.block );
		}

		static words( name ) {
			return String( name )
				.split( /[-_\s]+/ )
				.filter( Boolean )
				.map( ( word ) => word.charAt( 0 ).toUpperCase() + word.slice( 1 ) )
				.join( ' ' );
		}

		// handlers: onSelect(select), loadPart(slug) -> text, onMove(source, target, position),
		// canMove(...) -> '' or why not, onDelete(entry), onName(entry, value), onClass(entry, value),
		// onAutoBem(entry).
		constructor( container, titleEl, handlers ) {
			this.container = container;
			this.titleEl = titleEl;
			this.on = handlers;
			this.loadPart = handlers.loadPart;
			this.open = new Set();
			this.active = '';
			this.partCache = new Map();
			this.name = '';
			this.nodes = [];
			this.byKey = new Map();
			this.timer = null;
			this.partTimer = null;
			this.dragKey = '';
			this.editing = null; // { key, mode: 'name' | 'class' }
			this.rootFile = ''; // the file the shown tree is: '' = the template, or a component's name

			container.tabIndex = 0;
			container.setAttribute( 'role', 'tree' );
			container.setAttribute( 'aria-label', 'Page structure' );
			container.addEventListener( 'keydown', ( event ) => this.key( event ) );
		}

		// Sets the page shown: the markup of the open template. Collapsed until the user opens rows.
		// rootFile: whose markup it is ('' = the template; a component's name when editing one).
		setTemplate( text, name, rootFile = this.rootFile ) {
			this.rootFile = rootFile;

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
			this.timer = window.setTimeout( () => this.setTemplate( text, name, this.rootFile ), 250 );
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
		//   key, select (what clicking it does), tag, cls, label, isPart, isTop, count (children),
		//   file + line: where the element's own block is ('' = the template, else a part slug),
		//   inner: { file, line } of the block that holds its children, or null if it holds none.
		entries() {
			const list = [];
			const walk = ( nodes, prefix, file, depth ) => this.items( nodes, prefix, file ).forEach( ( { key, view } ) => {
				list.push( { key, ...view.entry, title: view.label, isTop: depth === 0, count: view.children.length, select: view.select } );
				walk( view.children, key, view.childPart, depth + 1 );
			} );

			walk( this.nodes, '', this.rootFile, 0 );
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

		// The classes on the page (so a new part's name does not clash with one).
		classes() {
			return new Set( this.entries().map( ( item ) => item.cls ).filter( Boolean ) );
		}

		// Which copy of its class a row is (for the note to Claude): the 2nd .card__title is 1.
		copyOf( key, cls ) {
			if ( ! cls ) {
				return { index: 0, count: 1 };
			}

			const same = this.entries().filter( ( item ) => item.cls === cls );
			return { index: Math.max( 0, same.findIndex( ( item ) => item.key === key ) ), count: same.length };
		}

		// What selecting a row does: { line, htmlLine, cls, partSlug, key, index, count }.
		selection( key ) {
			const item = this.byKey.get( key ) || this.entry( key );
			return item ? { ...item.select, key, ...this.copyOf( key, item.cls ) } : null;
		}

		// Selects a row by key (canvas click). Returns its selection, or null.
		selectKey( key ) {
			if ( ! this.byKey.has( key ) ) {
				return null;
			}

			this.activate( key );
			return this.selection( key );
		}

		// After an insert or move: select the element whose block starts on this line of this file.
		// line 0 clears the selection. Returns its selection, or null.
		selectAt( file, line ) {
			const hit = line ? this.entries().find( ( item ) => item.file === file && item.line === line ) : null;

			if ( ! hit ) {
				this.active = '';
				this.render();
				return null;
			}

			this.activate( hit.key );
			return this.selection( hit.key );
		}

		// A template part whose element the template draws ({"tagName":"section","className":"hero"}):
		// WordPress's wrapper IS the section, and the part file holds only what is inside it.
		static ownsElement( node ) {
			return Boolean( node.part && ( node.attrs.tagName || node.attrs.className ) );
		}

		// The part file's own outer element (older parts: one <section> inside WordPress's wrapper), or null.
		outerOf( node ) {
			if ( StructureTree.ownsElement( node ) ) {
				return null;
			}

			const inside = this.partCache.get( node.part ) || [];
			return inside.length === 1 ? inside[ 0 ] : null;
		}

		// ---- Rows and the canvas page ----
		// Each block renders one element, in order, so a row's key is also its place in the page:
		// key "1.2.0" = 2nd child of .wp-site-blocks, its 3rd child, its 1st child. A part adds one
		// level: its wrapper element holds the part's own outer element.

		// Page position (child indexes from the page root) -> { key, used } of the deepest row it
		// reaches; used = how many steps of the position belong to that row's element.
		resolvePath( path ) {
			let list = this.nodes;
			let prefix = '';
			let best = null;
			let i = 0;

			while ( i < path.length ) {
				const index = path[ i ];
				const node = list[ index ];

				if ( ! node ) {
					break;
				}

				const key = prefix === '' ? String( index ) : prefix + '.' + index;
				i++;

				const own = i;

				if ( node.loop ) {
					// Inside a loop, WordPress adds a <ul> and one <li> per post: they are no row's
					// element. The steps after them are the repeated item's own elements.
					const item = ds.BlockParser.itemOf( node );

					if ( item && i < path.length ) {
						i += Math.min( 2, path.length - i );
					}

					list = item && i - own === 2 ? item.children : [];
				} else if ( node.part ) {
					if ( StructureTree.HIDDEN_PARTS.includes( node.part ) ) {
						break;
					}

					const inside = this.partCache.get( node.part ) || [];
					const outer = this.outerOf( node );

					if ( outer && i < path.length ) {
						i++; // wrapper -> the part's own element
					}

					list = outer ? outer.children : inside;
				} else {
					list = node.children;
				}

				if ( this.byKey.has( key ) ) {
					best = { key, used: node.loop ? own : i };
				}

				prefix = key;
			}

			return best;
		}

		// A row's place in the page (see resolvePath), or null.
		pathOf( key ) {
			const path = [];
			const steps = key.split( '.' ).map( Number );
			let list = this.nodes;

			for ( const [ step, index ] of steps.entries() ) {
				const node = list[ index ];
				const last = step === steps.length - 1;

				if ( ! node ) {
					return null;
				}

				path.push( index );

				// The loop row itself is the query's element: only rows inside it go through the <ul>/<li>.
				if ( node.loop && last ) {
					break;
				}

				if ( node.loop ) {
					// The loop's <ul> (after any blocks before it that draw an element), its first <li>.
					const item = ds.BlockParser.itemOf( node );
					const before = item ? node.children.slice( 0, node.children.indexOf( item ) ).filter( ( child ) => child.block !== 'query-no-results' ).length : 0;

					path.push( before, 0 );
					list = item ? item.children : [];
				} else if ( node.part ) {
					const inside = this.partCache.get( node.part ) || [];
					const outer = this.outerOf( node );

					if ( outer ) {
						path.push( 0 );
					}

					list = outer ? outer.children : inside;
				} else {
					list = node.children;
				}
			}

			return path;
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

			const rows = this.rows( this.nodes, '', 0, this.rootFile );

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

			// A copy of a component: one purple row. What is inside is edited in the component.
			if ( node.component ) {
				const title = this.on.componentTitle ? this.on.componentTitle( node.component ) : StructureTree.words( node.component );

				return {
					tag: title,
					label: node.label,
					children: [],
					kind: 'component',
					select: { line: node.line, htmlLine: node.htmlLine, cls: '', partSlug: file },
					childPart: file,
					entry: { file, line: node.line, inner: null, tag: title, cls: '', label: node.label, isPart: false, isComponent: true, component: node.component, attrs: node.attrs },
				};
			}

			// A loop: its rows are what repeats once per post (the post template's blocks).
			if ( node.loop ) {
				const item = ds.BlockParser.itemOf( node );
				const type = node.attrs.query && node.attrs.query.postType ? node.attrs.query.postType : '';

				return {
					tag: 'loop',
					label: node.label || StructureTree.words( type || 'posts' ),
					children: item ? item.children : [],
					kind: 'loop',
					select: { line: node.line, htmlLine: node.htmlLine, cls: node.cls, partSlug: file },
					childPart: file,
					entry: { file, line: node.line, inner: item ? { file, line: item.line } : null, tag: 'loop', cls: node.cls, label: node.label, isPart: false, isLoop: true, attrs: node.attrs },
				};
			}

			if ( ! node.part ) {
				return {
					tag: node.tag,
					label: StructureTree.label( node ),
					children: node.children,
					select: { line: node.line, htmlLine: node.htmlLine, cls: node.cls, partSlug: file },
					childPart: file,
					entry: { file, line: node.line, inner: holds( node ) ? { file, line: node.line } : null, tag: node.tag, cls: node.cls, label: node.label, isPart: false },
				};
			}

			const inside = this.partCache.get( node.part ) || [];
			const owns = StructureTree.ownsElement( node );
			const outer = this.outerOf( node );
			const tag = outer ? outer.tag : node.tag;
			const cls = outer ? outer.cls : owns ? node.cls : '';

			// The template draws the part's element (tagName, className on the template part): the
			// part file holds only what is inside it. Tag, class and label are edited on the template.
			if ( owns ) {
				return {
					tag,
					label: StructureTree.words( node.part ),
					children: inside,
					select: { line: 1, htmlLine: 1, cls, partSlug: node.part },
					childPart: node.part,
					isPart: true,
					entry: {
						file,
						line: node.line,
						inner: { file: node.part, line: 0, whole: true },
						outer: { file, line: node.line },
						tag,
						cls,
						label: node.part,
						isPart: true,
						owns: true,
					},
				};
			}

			return {
				tag,
				label: StructureTree.words( node.part ),
				children: outer ? outer.children : inside,
				select: { line: outer ? outer.line : 1, htmlLine: outer ? outer.htmlLine : 1, cls, partSlug: node.part },
				childPart: node.part,
				isPart: true,
				entry: {
					file,
					line: node.line,
					inner: outer && holds( outer ) ? { file: node.part, line: outer.line } : null,
					outer: outer ? { file: node.part, line: outer.line } : null,
					tag,
					cls,
					label: node.part,
					isPart: true,
				},
			};
		}

		row( view, key, depth ) {
			const wrap = document.createElement( 'div' );
			const line = document.createElement( 'div' );
			const expandable = view.children.length > 0;
			const isOpen = this.open.has( key );
			const editing = this.editing && this.editing.key === key ? this.editing.mode : '';

			wrap.setAttribute( 'role', 'none' );
			line.className = 'ds-node' + ( this.active === key ? ' is-active' : '' ) + ( view.isPart ? ' is-part' : '' ) + ( view.kind ? ' is-' + view.kind : '' );
			line.dataset.key = key;
			line.draggable = ! editing;
			line.setAttribute( 'role', 'treeitem' );
			line.setAttribute( 'aria-selected', String( this.active === key ) );

			if ( expandable ) {
				line.setAttribute( 'aria-expanded', String( isOpen ) );
			}

			line.style.paddingLeft = 6 + depth * 14 + 'px';
			line.title = view.kind === 'component' ? 'A copy of the component ' + view.tag + '. Its values are in the Selected panel.' : view.select.cls ? '.' + view.select.cls : 'No class yet';

			const arrow = document.createElement( 'span' );
			arrow.className = 'ds-node__arrow' + ( expandable ? ( isOpen ? ' is-open' : '' ) : ' is-empty' );
			line.append( arrow );

			const tag = document.createElement( 'span' );
			tag.className = 'ds-node__tag';
			tag.textContent = '<' + view.tag + '>';
			line.append( tag );

			if ( editing ) {
				line.append( this.editBox( key, editing ) );
			} else {
				const label = document.createElement( 'span' );
				label.className = 'ds-node__label';
				label.textContent = view.label;
				label.addEventListener( 'dblclick', ( event ) => {
					event.stopPropagation();
					this.startEdit( key, 'name' );
				} );
				line.append( label );

				if ( view.select.cls ) {
					const cls = document.createElement( 'span' );
					cls.className = 'ds-node__cls';
					cls.textContent = '.' + view.select.cls;
					line.append( cls );
				}

				if ( this.active === key ) {
					line.append( this.controls( key ) );
				}
			}

			wrap.append( line );

			arrow.addEventListener( 'click', ( event ) => {
				event.stopPropagation();
				this.toggle( key, ! this.open.has( key ) );
			} );

			line.addEventListener( 'click', () => this.choose( key ) );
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
			if ( ! this.byKey.has( key ) ) {
				return;
			}

			this.active = key;
			this.render();
			this.container.focus( { preventScroll: true } );
			this.on.onSelect( this.selection( key ) );
		}

		// ---- Controls on the selected row ----

		controls( key ) {
			const item = this.byKey.get( key );
			const box = document.createElement( 'span' );
			const button = ( icon, title, run ) => {
				const el = document.createElement( 'button' );

				el.type = 'button';
				el.className = 'ds-node__btn';
				el.title = title;
				el.setAttribute( 'aria-label', title );
				el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + StructureTree.ICONS[ icon ] + '</svg>';
				el.addEventListener( 'click', ( event ) => {
					event.stopPropagation();
					run();
				} );
				box.append( el );
			};

			box.className = 'ds-node__tools';
			button( 'name', item.isPart ? 'Rename the part (F2)' : 'Name (F2)', () => this.startEdit( key, 'name' ) );

			if ( ! item.isPart && ! item.isComponent ) {
				button( 'class', item.cls ? 'Change the class' : 'Give it a class', () => this.startEdit( key, 'class' ) );
			}

			if ( item.isTop && ! item.isComponent && ! item.isLoop ) {
				button( 'bem', 'Auto-BEM: classes from the names inside', () => this.on.onAutoBem( item ) );
			}

			if ( this.on.onAddToChat ) {
				button( 'chat', 'Add to the Claude prompt', () => this.on.onAddToChat( item ) );
			}

			button( 'delete', 'Delete (Del)', () => this.on.onDelete( item ) );
			return box;
		}

		startEdit( key, mode ) {
			const item = this.byKey.get( key );

			if ( ! item || ( mode === 'class' && ( item.isPart || item.isComponent ) ) ) {
				return;
			}

			this.active = key;
			this.editing = { key, mode };
			this.render();

			const input = this.container.querySelector( '.ds-node__edit' );

			if ( input ) {
				input.focus();
				input.select();
			}
		}

		// Enter or leaving the box saves, Esc cancels.
		editBox( key, mode ) {
			const item = this.byKey.get( key );
			const input = document.createElement( 'input' );
			let done = false;
			const finish = ( save ) => {
				if ( done ) {
					return;
				}

				done = true;
				this.editing = null;
				this.render();
				this.container.focus( { preventScroll: true } );

				const value = input.value.trim();

				if ( save && value !== input.defaultValue ) {
					( mode === 'class' ? this.on.onClass : this.on.onName )( item, value );
				}
			};

			input.className = 'ds-node__edit' + ( mode === 'class' ? ' is-class' : '' );
			input.value = mode === 'class' ? item.cls : item.label || '';
			input.defaultValue = input.value;
			input.placeholder = mode === 'class' ? 'block__element' : 'Name, e.g. Title';
			input.spellcheck = false;
			input.setAttribute( 'aria-label', mode === 'class' ? 'Class' : 'Name' );

			if ( mode === 'class' ) {
				input.title = 'The BEM class. Changing it renames every copy in this file and its styles.';
			} else if ( item.isPart ) {
				input.title = 'Renames the part: its files, classes and where pages use it';
			} else {
				input.title = 'A name for Structure. Auto-BEM turns it into a class.';
			}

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
					this.startEdit( this.active, 'name' );
					break;
				case 'Delete':
				case 'Backspace':
					if ( this.active ) {
						this.on.onDelete( this.byKey.get( this.active ) );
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
				const problem = this.on.canMove( this.byKey.get( this.dragKey ), this.byKey.get( key ), position );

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
				this.on.onMove( source, this.byKey.get( key ), position );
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
				row.title = item && item.cls ? '.' + item.cls : 'No class yet';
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
