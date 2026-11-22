( function ( ds ) {
	'use strict';

	const el = ( tag, cls, text ) => {
		const node = document.createElement( tag );

		if ( cls ) {
			node.className = cls;
		}

		if ( text !== undefined ) {
			node.textContent = text;
		}

		return node;
	};

	// Artefacts: the theme's files as folders and files. Everything starts collapsed;
	// opening a file opens the folders above it.
	// Search (top): file names filter the tree as you type (folders with a match open), and the
	// lines of the files that hold the text list under it (REST files/search, one request after
	// a pause). onOpenAt( path, line ) opens a file at a line.
	class FileTree {
		constructor( container, onOpen, onOpenAt ) {
			this.container = container;
			this.onOpen = onOpen;
			this.onOpenAt = onOpenAt;
			this.buttons = new Map();
			this.active = null;
			this.query = '';
			this.before = null; // the folders open before a search, given back when it is cleared
			this.asked = 0;

			this.buildSearch();
			this.list = el( 'div', 'ds-tree__list' );
			this.none = el( 'p', 'ds-tree__note' );
			this.none.hidden = true;
			this.hits = el( 'div', 'ds-tree__hits' );
			this.hits.hidden = true;
			container.append( this.bar, this.list, this.none, this.hits );
		}

		async load() {
			const nodes = await ds.Api.tree();
			const openPaths = this.query ? this.before || new Set() : this.openFolders();

			this.buttons.clear();
			this.list.replaceChildren( ...nodes.map( ( node ) => this.build( node, openPaths ) ) );
			this.setActive( this.active );

			if ( this.query ) {
				this.filter();
			}
		}

		// Remember which folders are open so a refresh does not close them.
		openFolders() {
			return new Set( [ ...this.list.querySelectorAll( 'details[open]' ) ].map( ( d ) => d.dataset.path ) );
		}

		build( node, openPaths ) {
			if ( node.type === 'file' ) {
				const button = el( 'button', 'ds-item ds-item--file' );
				const name = el( 'span', 'ds-tree__name', node.name );

				button.type = 'button';
				button.title = node.path;
				button.dataset.name = node.name;
				button.append( FileTree.ext( node.name ), name );
				button.addEventListener( 'click', () => this.onOpen( node.path ) );
				this.buttons.set( node.path, button );
				return button;
			}

			const details = document.createElement( 'details' );
			details.className = 'ds-dir';
			details.dataset.path = node.path;
			details.open = openPaths.has( node.path );

			const summary = document.createElement( 'summary' );
			const count = document.createElement( 'span' );

			count.className = 'ds-dir__count';
			count.textContent = this.countFiles( node );
			summary.append( document.createTextNode( node.name ), count );

			const body = document.createElement( 'div' );
			body.className = 'ds-dir__body';
			body.append( ...node.children.map( ( child ) => this.build( child, openPaths ) ) );

			details.append( summary, body );
			return details;
		}

		static ext( name ) {
			const ext = name.split( '.' ).pop().toLowerCase();

			return el( 'span', 'ds-ext ds-ext--' + ext, ext );
		}

		countFiles( node ) {
			return node.children.reduce(
				( total, child ) => total + ( child.type === 'file' ? 1 : this.countFiles( child ) ),
				0
			);
		}

		setActive( path ) {
			this.active = path;
			this.buttons.forEach( ( button, p ) => button.classList.toggle( 'is-active', p === path ) );

			const button = this.buttons.get( path );

			for ( let node = button && button.parentElement; node; node = node.parentElement ) {
				if ( node.tagName === 'DETAILS' ) {
					node.open = true;
				}
			}
		}

		showError( message ) {
			this.list.textContent = message;
		}

		// ---- Search ----

		buildSearch() {
			this.bar = el( 'div', 'ds-tree__search' );
			this.input = el( 'input' );
			this.clear = el( 'button', 'ds-tree__clear', '×' );

			this.input.type = 'text';
			this.input.spellcheck = false;
			this.input.placeholder = 'Search files';
			this.input.setAttribute( 'aria-label', 'Search file names and contents' );
			this.input.addEventListener( 'input', () => this.search( this.input.value ) );
			this.input.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Escape' && this.input.value ) {
					event.preventDefault(); // clears the search; it does not close the view
					this.reset();
				}
			} );

			this.clear.type = 'button';
			this.clear.title = 'Clear the search (Esc)';
			this.clear.hidden = true;
			this.clear.addEventListener( 'click', () => {
				this.reset();
				this.input.focus();
			} );

			this.bar.append( this.input, this.clear );
		}

		reset() {
			this.input.value = '';
			this.search( '' );
		}

		search( value ) {
			const query = value.trim();

			if ( query && ! this.query ) {
				this.before = this.openFolders();
			}

			this.query = query;
			this.clear.hidden = ! query;
			this.filter();

			window.clearTimeout( this.timer );

			if ( query.length < 2 ) {
				this.asked++; // an answer still on its way is ignored
				this.hits.hidden = true;
				this.hits.replaceChildren();
				return;
			}

			this.timer = window.setTimeout( () => this.searchContents( query ), 250 );
		}

		// File names: show matching files and the folders above them (opened); give the open
		// folders back when the search is cleared.
		filter() {
			const query = this.query.toLowerCase();
			const byPath = query.includes( '/' );
			let found = 0;

			this.buttons.forEach( ( button, path ) => {
				const name = button.dataset.name;
				const match = ! query || ( byPath ? path : name ).toLowerCase().includes( query );

				button.hidden = ! match;
				button.querySelector( '.ds-tree__name' ).replaceChildren( ...FileTree.marked( name, byPath ? '' : query ) );
				found += match ? 1 : 0;
			} );

			// Deepest folders first, so a folder sees whether its inner folders kept anything.
			[ ...this.list.querySelectorAll( 'details' ) ].reverse().forEach( ( details ) => {
				if ( ! query ) {
					details.hidden = false;
					details.open = this.before ? this.before.has( details.dataset.path ) : details.open;
					return;
				}

				const body = details.querySelector( ':scope > .ds-dir__body' );
				const shown = [ ...body.children ].some( ( child ) => ! child.hidden );

				details.hidden = ! shown;
				details.open = shown;
			} );

			if ( ! query ) {
				this.before = null;
				this.setActive( this.active );
			}

			this.none.hidden = ! query || found > 0;
			this.none.textContent = 'No file name has "' + this.query + '".';
		}

		// Text split into plain parts and <mark> parts where it holds the query (any case).
		static marked( text, query ) {
			if ( ! query ) {
				return [ document.createTextNode( text ) ];
			}

			const parts = [];
			const lower = text.toLowerCase();
			let from = 0;
			let at = lower.indexOf( query );

			while ( at !== -1 ) {
				if ( at > from ) {
					parts.push( document.createTextNode( text.slice( from, at ) ) );
				}

				parts.push( el( 'mark', 'ds-tree__mark', text.slice( at, at + query.length ) ) );
				from = at + query.length;
				at = lower.indexOf( query, from );
			}

			if ( from < text.length ) {
				parts.push( document.createTextNode( text.slice( from ) ) );
			}

			return parts;
		}

		// File contents: every line that holds the text, under the tree. Only the newest answer shows.
		async searchContents( query ) {
			const ask = ++this.asked;
			let result;

			try {
				result = await ds.Api.searchFiles( query );
			} catch ( error ) {
				result = { files: [], error: error.message || 'Could not search.' };
			}

			if ( ask !== this.asked ) {
				return;
			}

			this.showHits( query, result );
		}

		showHits( query, result ) {
			const files = result.files || [];
			const lines = files.reduce( ( total, file ) => total + file.count, 0 );
			const head = el( 'div', 'ds-tree__hitshead' );

			head.append(
				el( 'span', '', 'In files' ),
				el( 'span', 'ds-dir__count', files.length ? lines + ( lines === 1 ? ' line' : ' lines' ) + ', ' + files.length + ( files.length === 1 ? ' file' : ' files' ) : '' )
			);

			const out = [ head ];

			if ( result.error || ! files.length ) {
				out.push( el( 'p', 'ds-tree__note', result.error || 'No file holds "' + query + '".' ) );
			}

			files.forEach( ( file ) => {
				const name = file.path.split( '/' ).pop();
				const row = el( 'button', 'ds-item ds-item--file ds-tree__hitfile' );

				row.type = 'button';
				row.title = file.path;
				row.append( FileTree.ext( name ), el( 'span', 'ds-tree__name', name ), el( 'span', 'ds-dir__count', String( file.count ) ) );
				row.addEventListener( 'click', () => this.onOpenAt( file.path, file.hits[ 0 ] ? file.hits[ 0 ].line : 1 ) );
				out.push( row );

				file.hits.forEach( ( hit ) => {
					const line = el( 'button', 'ds-tree__hit' );
					const text = el( 'span', 'ds-tree__hittext' );

					line.type = 'button';
					line.title = file.path + ', line ' + hit.line;
					// The server says where the match is (it may be `&__title` for hero__title).
					text.append(
						document.createTextNode( hit.text.slice( 0, hit.at ) ),
						el( 'mark', 'ds-tree__mark', hit.text.slice( hit.at, hit.at + hit.len ) ),
						document.createTextNode( hit.text.slice( hit.at + hit.len ) )
					);
					line.append( el( 'span', 'ds-tree__line', String( hit.line ) ), text );
					line.addEventListener( 'click', () => this.onOpenAt( file.path, hit.line ) );
					out.push( line );
				} );

				if ( file.count > file.hits.length ) {
					out.push( el( 'p', 'ds-tree__more', '+' + ( file.count - file.hits.length ) + ' more in this file' ) );
				}
			} );

			if ( result.more ) {
				out.push( el( 'p', 'ds-tree__note', 'Stopped at 300 lines: type more to narrow it.' ) );
			}

			this.hits.replaceChildren( ...out );
			this.hits.hidden = false;
		}
	}

	ds.FileTree = FileTree;
} )( window.DeskStudio );
