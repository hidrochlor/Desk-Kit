( function ( ds ) {
	'use strict';

	// Insert, move and delete whole blocks, the way page builders do it, by editing the HTML pane.
	// Every action is one undo step (Ctrl+Z in the HTML pane) and nothing saves until Ctrl+S.
	//
	// Where an insert goes depends on what is selected (in Structure or on the canvas):
	// - section: a new top-level section below the section the selection is in.
	// - div: inside a selected section; next to (after) a selected div or anything else.
	// - heading, image, link: inside a selected container (section, div); after anything else.
	//
	// Rows are Structure entries (StructureTree.entries): { file, line, inner, tag, cls, key }.
	// file '' is the open template, otherwise a part slug.
	class BlockActions {
		constructor( { editors, structure, openFile, onDone, onMessage } ) {
			this.editors = editors;
			this.structure = structure;
			this.openFile = openFile;
			this.onDone = onDone;
			this.onMessage = onMessage;
		}

		pane() {
			return this.editors.pane( 'html' );
		}

		// ---- Insert ----

		async insert( kind ) {
			const selected = this.structure.selectedEntry();

			if ( kind === 'section' ) {
				return this.insertSection( selected );
			}

			if ( ! selected ) {
				this.onMessage( 'Select an element first (in Structure or on the canvas).' );
				return false;
			}

			const inside = Boolean( selected.inner ) && ( kind !== 'div' || selected.tag !== 'div' );
			const where = inside ? selected.inner : selected;

			if ( ! ( await this.openFile( where.file ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const nodes = ds.BlockParser.parse( text );
			const target = ds.BlockParser.findLine( nodes, where.line );

			if ( ! target ) {
				this.onMessage( 'Could not find the selected element. Save, then try again.' );
				return false;
			}

			const holder = inside ? target : ds.BlockParser.parentOf( nodes, target );
			const snippet = ds.BlockInserter.snippet( kind, {
				base: BlockActions.base( selected.cls ),
				level: BlockActions.headingLevel( nodes, holder ),
			} );
			const spot = inside ? BlockActions.insideEnd( text, target ) : { at: target.end, gap: true };

			return this.write( where.file, text, [], spot, snippet );
		}

		// A new section below the top-level section the selection is in, or at the end of <main>.
		async insertSection( selected ) {
			if ( ! ( await this.openFile( '' ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const nodes = ds.BlockParser.parse( text );
			const top = selected ? this.structure.topEntry( selected.key ) : null;
			const anchor = top ? ds.BlockParser.findLine( nodes, top.line ) : null;
			let spot;

			if ( anchor ) {
				spot = { at: anchor.end, gap: true };
			} else {
				const main = BlockActions.find( nodes, ( node ) => node.tag === 'main' );
				spot = main ? BlockActions.insideEnd( text, main ) : { at: text.trimEnd().length, gap: true };
			}

			const name = BlockActions.unique( 'section', this.structure.classes() );
			return this.write( '', text, [], spot, ds.BlockInserter.snippet( 'section', { base: name, level: 2 } ) );
		}

		// ---- Move (drag and drop in Structure) ----

		// Why a drop is not allowed, or '' when it is. position: before | after | inside.
		moveProblem( source, target, position ) {
			if ( ! source || ! target ) {
				return 'Nothing to move.';
			}

			if ( target.key === source.key || target.key.startsWith( source.key + '.' ) ) {
				return 'An element cannot go inside itself.';
			}

			if ( position === 'inside' && ! target.inner ) {
				return 'Only sections and divs can hold other elements.';
			}

			const file = position === 'inside' ? target.inner.file : target.file;

			if ( file !== source.file ) {
				return 'Moving between a part and the page is not supported yet.';
			}

			return '';
		}

		async move( source, target, position ) {
			const problem = this.moveProblem( source, target, position );

			if ( problem ) {
				this.onMessage( problem );
				return false;
			}

			if ( ! ( await this.openFile( source.file ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const nodes = ds.BlockParser.parse( text );
			const from = ds.BlockParser.findLine( nodes, source.line );
			const to = ds.BlockParser.findLine( nodes, position === 'inside' ? target.inner.line : target.line );

			if ( ! from || ! to ) {
				this.onMessage( 'Could not find those elements. Save, then try again.' );
				return false;
			}

			let spot;

			if ( position === 'before' ) {
				spot = { at: to.start, gap: false, after: true };
			} else if ( position === 'after' ) {
				spot = { at: to.end, gap: true };
			} else {
				spot = BlockActions.insideEnd( text, to );
			}

			return this.write( source.file, text, [ ds.BlockSync.removal( text, from ) ], spot, text.slice( from.start, from.end ) );
		}

		// ---- Delete ----

		async remove( entry ) {
			if ( ! entry || ! ( await this.openFile( entry.file ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );

			if ( ! node ) {
				return false;
			}

			this.replace( text, ds.BlockSync.apply( text, [ ds.BlockSync.removal( text, node ) ] ) );
			this.onDone( entry.file, 0 );
			return true;
		}

		// ---- Text ----

		// Puts block text at a spot (after taking the removals out) and reports where it landed.
		// spot: { at, gap } (gap: a blank line before it) or { at, after: true } (a blank line after it).
		write( file, text, removals, spot, block ) {
			const insertText = spot.gap ? '\n\n' + block : spot.after ? block + '\n\n' : block;
			const insertion = { from: spot.at, to: spot.at, text: insertText };
			const next = BlockActions.applyAll( text, [ ...removals, insertion ] );
			const removedBefore = removals.reduce( ( sum, edit ) => sum + ( edit.to <= spot.at ? edit.to - edit.from : 0 ), 0 );
			const start = spot.at - removedBefore + ( spot.gap ? 2 : 0 );

			this.replace( text, next );
			this.onDone( file, new ds.LineCounter( next ).at( start ) );
			return true;
		}

		// Removals first where they share a start with the insertion, so the insertion is not cut.
		static applyAll( text, edits ) {
			return [ ...edits ]
				.sort( ( a, b ) => b.from - a.from || b.to - b.from - ( a.to - a.from ) )
				.reduce( ( out, edit ) => out.slice( 0, edit.from ) + edit.text + out.slice( edit.to ), text );
		}

		// Swaps only the part of the text that changed, as one undo step.
		replace( before, after ) {
			const cm = this.pane().cm;

			if ( ! cm ) {
				this.pane().textarea.value = after;
				this.pane().textarea.dispatchEvent( new Event( 'input' ) );
				return;
			}

			let head = 0;

			while ( head < before.length && head < after.length && before[ head ] === after[ head ] ) {
				head++;
			}

			let tail = 0;

			while ( tail < before.length - head && tail < after.length - head && before[ before.length - 1 - tail ] === after[ after.length - 1 - tail ] ) {
				tail++;
			}

			cm.replaceRange( after.slice( head, after.length - tail ), cm.posFromIndex( head ), cm.posFromIndex( before.length - tail ), ds.BlockMarkers.ORIGIN );
		}

		// Where a block goes as the last thing inside a container.
		static insideEnd( text, node ) {
			if ( node.children.length ) {
				return { at: node.children[ node.children.length - 1 ].end, gap: true };
			}

			// Empty: straight after the container's opening tag, like WordPress writes it.
			const open = text.slice( node.openEnd ).match( /^\s*<[a-zA-Z][^>]*>/ );
			return { at: node.openEnd + ( open ? open[ 0 ].length : 0 ), gap: false };
		}

		// ---- Naming and outline ----

		// The BEM block of a class: "card__title--big" -> "card".
		static base( cls ) {
			return ( cls || '' ).split( '__' )[ 0 ].split( '--' )[ 0 ] || 'block';
		}

		static unique( name, taken ) {
			let candidate = name;

			for ( let i = 2; taken.has( candidate ); i++ ) {
				candidate = name + '-' + i;
			}

			return candidate;
		}

		// The heading level that fits here: the same as a heading beside it, one deeper than the
		// nearest heading further up, h2 at the top. h1 stays the page title, so next to it is h2.
		static headingLevel( nodes, holder ) {
			for ( let box = holder; ; box = ds.BlockParser.parentOf( nodes, box ) || null ) {
				const list = box ? box.children : nodes;
				const levels = list.filter( ( node ) => node.block === 'heading' ).map( ( node ) => Number( node.tag.charAt( 1 ) ) );

				if ( levels.length ) {
					const level = Math.min( ...levels );
					return Math.min( 6, Math.max( 2, box === holder ? level : level + 1 ) );
				}

				if ( ! box ) {
					return 2;
				}
			}
		}

		static find( nodes, test ) {
			for ( const node of nodes ) {
				if ( test( node ) ) {
					return node;
				}

				const inside = BlockActions.find( node.children, test );

				if ( inside ) {
					return inside;
				}
			}

			return null;
		}
	}

	ds.BlockActions = BlockActions;
} )( window.DeskStudio );
