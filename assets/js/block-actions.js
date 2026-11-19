( function ( ds ) {
	'use strict';

	// Insert, move, rename and delete whole blocks, the way page builders do it.
	// Each action edits the file in its pane buffer (one Ctrl+Z step) and saves that file at once,
	// so the canvas shows the result. Typing in the code panes still waits for Ctrl+S.
	//
	// Where an insert goes depends on what is selected (in Structure or on the canvas):
	// - section: a new part (parts/x.html + styles + script, starting with an h2), placed in the
	//   template below the section the selection is in, or at the end of <main>.
	// - div: inside a selected section; next to (after) a selected div or anything else.
	// - heading, image, link: inside a selected container (section, div); after anything else.
	//
	// Rows are Structure entries (StructureTree.entries): { key, file, line, inner, tag, cls, isPart }.
	// file '' is the open template, otherwise a part slug.
	class BlockActions {
		static NAME = /^[a-z][a-z0-9-]*(__[a-z0-9-]+)?(--[a-z0-9-]+)?$/;

		// app: { openFile(file), onDone(file, line), onMessage(text), createPart(name), renamePart(from, to), styles(file) }
		constructor( { editors, structure, app } ) {
			this.editors = editors;
			this.structure = structure;
			this.app = app;
			this.busy = false;
		}

		pane() {
			return this.editors.pane( 'html' );
		}

		// Runs one action at a time; a second click while saving is ignored.
		async run( task ) {
			if ( this.busy ) {
				return false;
			}

			this.busy = true;

			try {
				return await task();
			} catch ( error ) {
				this.app.onMessage( error.message || 'That did not work.' );
				return false;
			} finally {
				this.busy = false;
			}
		}

		// ---- Insert ----

		insert( kind ) {
			return this.run( () => ( kind === 'section' ? this.insertSection() : this.insertBlock( kind ) ) );
		}

		async insertBlock( kind ) {
			const selected = this.structure.selectedEntry();

			if ( ! selected ) {
				this.app.onMessage( 'Select an element first (in Structure or on the canvas).' );
				return false;
			}

			const inside = Boolean( selected.inner ) && ( kind !== 'div' || selected.tag !== 'div' );
			const where = inside ? selected.inner : selected;

			if ( ! ( await this.app.openFile( where.file ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const nodes = ds.BlockParser.parse( text );
			const target = ds.BlockParser.findLine( nodes, where.line );

			if ( ! target ) {
				this.app.onMessage( 'Could not find the selected element.' );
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

		// A new part, placed in the template below the selected section (or at the end of <main>).
		async insertSection() {
			const selected = this.structure.selectedEntry();
			const top = selected ? this.structure.topEntry( selected.key ) : null;
			// Not a part name, and not a class already on the page (the new part's class is its name).
			const name = BlockActions.unique( 'section', new Set( [ ...this.app.partNames(), ...this.structure.classes() ] ) );

			await this.app.createPart( name );

			if ( ! ( await this.app.openFile( '' ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const nodes = ds.BlockParser.parse( text );
			const anchor = top && top.file === '' ? ds.BlockParser.findLine( nodes, top.line ) : null;
			let spot;

			if ( anchor ) {
				spot = { at: anchor.end, gap: true };
			} else {
				const main = BlockActions.find( nodes, ( node ) => node.tag === 'main' );
				spot = main ? BlockActions.insideEnd( text, main ) : { at: text.trimEnd().length, gap: true };
			}

			return this.write( '', text, [], spot, '<!-- wp:template-part {"slug":"' + name + '"} /-->' );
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

		move( source, target, position ) {
			return this.run( async () => {
				const problem = this.moveProblem( source, target, position );

				if ( problem ) {
					this.app.onMessage( problem );
					return false;
				}

				if ( ! ( await this.app.openFile( source.file ) ) ) {
					return false;
				}

				const text = this.pane().value();
				const nodes = ds.BlockParser.parse( text );
				const from = ds.BlockParser.findLine( nodes, source.line );
				const to = ds.BlockParser.findLine( nodes, position === 'inside' ? target.inner.line : target.line );

				if ( ! from || ! to ) {
					this.app.onMessage( 'Could not find those elements.' );
					return false;
				}

				let spot;

				if ( position === 'before' ) {
					spot = { at: to.start, after: true };
				} else if ( position === 'after' ) {
					spot = { at: to.end, gap: true };
				} else {
					spot = BlockActions.insideEnd( text, to );
				}

				return this.write( source.file, text, [ ds.BlockSync.removal( text, from ) ], spot, text.slice( from.start, from.end ) );
			} );
		}

		// ---- Delete ----

		remove( entry ) {
			return this.run( async () => {
				if ( ! entry || ! ( await this.app.openFile( entry.file ) ) ) {
					return false;
				}

				const text = this.pane().value();
				const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );

				if ( ! node ) {
					return false;
				}

				this.pane().replaceText( ds.BlockSync.apply( text, [ ds.BlockSync.removal( text, node ) ] ) );
				await this.pane().saveFile();
				this.app.onDone( entry.file, 0 );
				return true;
			} );
		}

		// ---- Rename ----

		// What the rename box starts with: a part's name, or the element's class.
		static renameValue( entry ) {
			return entry.isPart ? entry.select.partSlug : entry.cls;
		}

		// Part row: renames the part (files, classes, slug). Element: renames its class in its file
		// (every copy, they share the class) and in its part's styles.
		rename( entry, value ) {
			return this.run( async () => {
				const name = String( value || '' ).trim().toLowerCase().replace( /\s+/g, '-' );
				const old = BlockActions.renameValue( entry );

				if ( ! name || name === old ) {
					return false;
				}

				if ( entry.isPart ) {
					if ( ! /^[a-z][a-z0-9-]{0,40}$/.test( name ) ) {
						this.app.onMessage( 'A part name uses lowercase letters, numbers and dashes.' );
						return false;
					}

					await this.app.renamePart( old, name );
					this.app.onDone( entry.file, entry.line );
					return true;
				}

				if ( ! BlockActions.NAME.test( name ) ) {
					this.app.onMessage( 'Use a BEM class: block, block__element or block--modifier (lowercase).' );
					return false;
				}

				if ( ! ( await this.app.openFile( entry.file ) ) ) {
					return false;
				}

				const html = this.pane();
				html.replaceText( BlockActions.renameInHtml( html.value(), old, name ) );

				const styles = await this.app.styles( entry.file );

				if ( styles ) {
					styles.replaceText( BlockActions.renameInScss( styles.value(), old, name ) );
					await styles.saveFile();
				}

				await html.saveFile();
				this.app.onDone( entry.file, entry.line );
				return true;
			} );
		}

		// The class and its modifiers (and, for a block, its elements) in class="" and "className".
		static renameInHtml( text, old, name ) {
			const swap = ( list ) => list.split( /(\s+)/ ).map( ( token ) => BlockActions.swapClass( token, old, name ) ).join( '' );

			if ( ! old ) {
				return text; // A row without a class: nothing to rename.
			}

			return text.replace( /((?:\sclass=|"className":)")([^"]*)"/g, ( _, head, list ) => head + swap( list ) + '"' );
		}

		static swapClass( token, old, name ) {
			if ( token === old ) {
				return name;
			}

			const isBlock = ! old.includes( '__' );

			if ( token.startsWith( old + '--' ) || ( isBlock && token.startsWith( old + '__' ) ) ) {
				return name + token.slice( old.length );
			}

			return token;
		}

		// .old (and its modifiers, and for a block its elements) and, when only the element part
		// changed, the nested "&__element" form.
		static renameInScss( text, old, name ) {
			const escape = ( value ) => value.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );
			const isBlock = ! old.includes( '__' );
			const follow = isBlock ? '(?=__|--|[^\\w-]|$)' : '(?=--|[^\\w-]|$)';
			let out = text.replace( new RegExp( '\\.' + escape( old ) + follow, 'g' ), '.' + name );

			const [ oldBlock, oldElement ] = old.split( '__' );
			const [ newBlock, newElement ] = name.split( '__' );

			if ( oldElement && newElement && oldBlock === newBlock ) {
				out = out.replace( new RegExp( '&__' + escape( oldElement ) + '(?=--|[^\\w-]|$)', 'g' ), '&__' + newElement );
			}

			return out;
		}

		// ---- Text ----

		// Puts block text at a spot (after taking the removals out), saves, and selects the result.
		// spot: { at, gap } (a blank line before it) or { at, after: true } (a blank line after it).
		async write( file, text, removals, spot, block ) {
			const insertText = spot.gap ? '\n\n' + block : spot.after ? block + '\n\n' : block;
			const insertion = { from: spot.at, to: spot.at, text: insertText };
			const next = BlockActions.applyAll( text, [ ...removals, insertion ] );
			const removedBefore = removals.reduce( ( sum, edit ) => sum + ( edit.to <= spot.at ? edit.to - edit.from : 0 ), 0 );
			const start = spot.at - removedBefore + ( spot.gap ? 2 : 0 );

			this.pane().replaceText( next );
			await this.pane().saveFile();
			this.app.onDone( file, new ds.LineCounter( next ).at( start ) );
			return true;
		}

		// Removals first where they share a start with the insertion, so the insertion is not cut.
		static applyAll( text, edits ) {
			return [ ...edits ]
				.sort( ( a, b ) => b.from - a.from || b.to - b.from - ( a.to - a.from ) )
				.reduce( ( out, edit ) => out.slice( 0, edit.from ) + edit.text + out.slice( edit.to ), text );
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
