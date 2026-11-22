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

		// app: { openFile(file), onDone(file, line), onMessage(text, isError = true), partNames(),
		//        createPart(name), renamePart(from, to), offerPartDelete(name),
		//        styles(file) -> Styles pane or null }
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
			if ( kind === 'section' ) {
				return this.run( () => this.insertSection() );
			}

			if ( kind === 'loop' ) {
				return this.run( () => this.insertBlock( ( nodes, holder, file, text ) => this.loopSnippet( text, file ) ) );
			}

			return this.run( () => this.insertBlock( ( nodes, holder ) => ds.BlockInserter.snippet( kind, { level: BlockActions.headingLevel( nodes, holder ) } ) ) );
		}

		// A copy of a component at the selection (same places as any element).
		insertComponent( name ) {
			return this.run( () => {
				const selected = this.structure.selectedEntry();

				if ( selected && this.where( selected ).file === name ) {
					this.app.onMessage( 'A component cannot hold a copy of itself.' );
					return false;
				}

				return this.insertBlock( () => '<!-- wp:desk/component ' + JSON.stringify( { name } ) + ' /-->' );
			} );
		}

		// Inside: a whole section, an empty div, or a loop (its repeated item). Else: right after.
		where( selected ) {
			const inside = Boolean( selected.inner ) && ( selected.isTop || selected.count === 0 || selected.isLoop );
			return { inside, ...( inside ? selected.inner : selected ) };
		}

		// snippet( nodes, holder, file, text ) -> the block markup to insert.
		async insertBlock( snippet ) {
			const selected = this.structure.selectedEntry();

			if ( ! selected ) {
				this.app.onMessage( 'Select an element first (in Structure or on the canvas).' );
				return false;
			}

			const where = this.where( selected );

			if ( ! ( await this.app.openFile( where.file ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const nodes = ds.BlockParser.parse( text );

			// Inside a part whose element the template draws: at the end of the part file.
			if ( where.inside && where.whole ) {
				const markup = snippet( nodes, null, where.file, text );
				return markup ? this.write( where.file, text, [], { at: text.trimEnd().length, gap: true }, markup ) : false;
			}

			const target = ds.BlockParser.findLine( nodes, where.line );

			if ( ! target ) {
				this.app.onMessage( 'Could not find the selected element.' );
				return false;
			}

			const holder = where.inside ? target : ds.BlockParser.parentOf( nodes, target );
			const markup = snippet( nodes, holder, where.file, text );
			const spot = where.inside ? BlockActions.insideEnd( text, target ) : { at: target.end, gap: true };

			return markup ? this.write( where.file, text, [], spot, markup ) : false;
		}

		// A loop over a post type: WordPress's query loop, with the post title as its first item
		// (replace it with a component). On that type's archive template it lists the posts
		// WordPress picked for the address ("inherit"), elsewhere the newest 12.
		loopSnippet( text, file ) {
			const type = this.app.loopType( file );
			const ids = [ ...text.matchAll( /"queryId":(\d+)/g ) ].map( ( match ) => Number( match[ 1 ] ) );
			const query = { perPage: 12, pages: 0, offset: 0, postType: type.slug, order: 'desc', orderBy: 'date', inherit: type.inherit };
			const attrs = { queryId: ids.length ? Math.max( ...ids ) + 1 : 1, query, metadata: { name: type.label } };

			return [
				'<!-- wp:query ' + JSON.stringify( attrs ) + ' -->',
				'<div class="wp-block-query"><!-- wp:post-template -->',
				'<!-- wp:post-title {"isLink":true} /-->',
				'<!-- /wp:post-template --></div>',
				'<!-- /wp:query -->',
			].join( '\n' );
		}

		// ---- Attributes of a block (component copies, loops, property connections) ----

		// Rewrites the hidden marker of a row's block with new attributes (one undo step), saves.
		// change( attrs ) -> the new attributes.
		setAttrs( entry, change ) {
			return this.run( async () => {
				if ( ! ( await this.app.openFile( entry.file ) ) ) {
					return false;
				}

				const text = this.pane().value();
				const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );

				if ( ! node ) {
					return false;
				}

				const marker = ds.BlockSync.marker( node.name, change( { ...node.attrs } ), node.selfClosing );

				if ( marker === text.slice( node.start, node.openEnd ) ) {
					return false;
				}

				this.pane().replaceText( text.slice( 0, node.start ) + marker + text.slice( node.openEnd ) );
				await this.pane().saveFile();
				this.app.onDone( entry.file, entry.line );
				return true;
			} );
		}

		// A copy's values: props { key: typed value }, map { key: 'post.title' | 'meta.price' }.
		setComponentValues( entry, props, map ) {
			const clean = ( object ) => Object.fromEntries( Object.entries( object ).filter( ( [ , value ] ) => value !== '' && value !== undefined && value !== null ) );

			return this.setAttrs( entry, ( attrs ) => {
				const next = { ...attrs, props: clean( props ), map: clean( map ) };

				[ 'props', 'map' ].forEach( ( key ) => {
					if ( ! Object.keys( next[ key ] ).length ) {
						delete next[ key ];
					}
				} );

				return next;
			} );
		}

		// Connects an element's attribute (content, url, text, alt) to a component property, or
		// disconnects it (key ''). Stored as Block Bindings, source "desk/prop".
		setBinding( entry, attribute, key ) {
			return this.setAttrs( entry, ( attrs ) => {
				const metadata = { ...( attrs.metadata || {} ) };
				const bindings = { ...( metadata.bindings || {} ) };

				if ( key ) {
					bindings[ attribute ] = { source: 'desk/prop', args: { key } };
				} else {
					delete bindings[ attribute ];
				}

				if ( Object.keys( bindings ).length ) {
					metadata.bindings = bindings;
				} else {
					delete metadata.bindings;
				}

				const next = { ...attrs, metadata };

				if ( ! Object.keys( metadata ).length ) {
					delete next.metadata;
				}

				return next;
			} );
		}

		// A loop's settings: { postType, inherit, perPage, order, orderBy, empty }. empty: the text
		// shown when there are no posts ('' = none; WordPress's "no results" block).
		setLoop( entry, settings ) {
			return this.run( async () => {
				if ( ! ( await this.app.openFile( entry.file ) ) ) {
					return false;
				}

				let text = this.pane().value();
				let node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );

				if ( ! node ) {
					return false;
				}

				const query = { ...( node.attrs.query || {} ) };

				[ 'postType', 'inherit', 'perPage', 'order', 'orderBy' ].forEach( ( key ) => {
					if ( settings[ key ] !== undefined ) {
						query[ key ] = settings[ key ];
					}
				} );

				text = text.slice( 0, node.start ) + ds.BlockSync.marker( node.name, { ...node.attrs, query }, false ) + text.slice( node.openEnd );

				if ( settings.empty !== undefined ) {
					node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );
					text = BlockActions.withEmptyMessage( text, node, settings.empty );
				}

				if ( text === this.pane().value() ) {
					return false;
				}

				this.pane().replaceText( text );
				await this.pane().saveFile();
				this.app.onDone( entry.file, entry.line );
				return true;
			} );
		}

		// The loop's "no results" block with this text: replaced, added after the item, or removed.
		static withEmptyMessage( text, loop, message ) {
			const current = loop.children.find( ( child ) => child.block === 'query-no-results' );
			const value = String( message || '' ).trim();
			const block = [
				'<!-- wp:query-no-results -->',
				'<!-- wp:paragraph -->',
				'<p>' + value.replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ) + '</p>',
				'<!-- /wp:paragraph -->',
				'<!-- /wp:query-no-results -->',
			].join( '\n' );

			if ( current ) {
				if ( value === BlockActions.emptyMessage( text, loop ) ) {
					return text;
				}

				if ( ! value ) {
					return ds.BlockSync.apply( text, [ ds.BlockSync.removal( text, current ) ] );
				}

				// Only the text of its paragraph changes; the paragraph keeps its class.
				const inner = text.slice( current.openEnd, current.closeStart );
				const match = inner.match( /(<p[^>]*>)([\s\S]*?)(<\/p>)/ );

				if ( match ) {
					const at = current.openEnd + match.index + match[ 1 ].length;
					return text.slice( 0, at ) + value.replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ) + text.slice( at + match[ 2 ].length );
				}

				return text.slice( 0, current.start ) + block + text.slice( current.end );
			}

			const item = ds.BlockParser.itemOf( loop );

			return value && item ? text.slice( 0, item.end ) + '\n\n' + block + text.slice( item.end ) : text;
		}

		// The text of the loop's "no results" message, or ''.
		static emptyMessage( text, loop ) {
			const current = loop.children.find( ( child ) => child.block === 'query-no-results' );
			const html = current ? text.slice( current.openEnd, current.closeStart ) : '';
			const match = html.match( /<p[^>]*>([\s\S]*?)<\/p>/ );

			return match ? match[ 1 ].replace( /<[^>]+>/g, '' ).replace( /&lt;/g, '<' ).replace( /&amp;/g, '&' ).trim() : '';
		}

		// A new part, placed in the template below the selected section (or at the end of <main>).
		async insertSection() {
			if ( this.structure.rootFile ) {
				this.app.onMessage( 'A component cannot hold a section. Use a div.' );
				return false;
			}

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

			return this.write( '', text, [], spot, '<!-- wp:template-part ' + JSON.stringify( { slug: name, tagName: 'section' } ) + ' /-->' );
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

			if ( position === 'inside' && ( ! target.inner || target.inner.whole ) ) {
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

		// Deleting a part row takes it off the page. When no page uses the part any more, its files
		// can go too (asked first; committed files can be brought back from Git).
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

				if ( entry.isPart ) {
					await this.app.offerPartDelete( entry.label );
				}

				return true;
			} );
		}

		// ---- Selected panel: tag, text, link, image, aria-label ----

		// target: the block whose element changes ({ file, line }: for a part row, its outer element).
		// select: the Structure row to keep selected afterwards ({ file, line }).
		updateElement( target, select, changes ) {
			return this.run( async () => {
				if ( ! ( await this.app.openFile( target.file ) ) ) {
					return false;
				}

				const text = this.pane().value();
				const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), target.line );

				if ( ! node ) {
					return false;
				}

				const next = ds.ElementMarkup.apply( text, node, changes );

				if ( next === text ) {
					return false;
				}

				this.pane().replaceText( next );
				await this.pane().saveFile();
				this.app.onDone( select.file, select.line );
				return true;
			} );
		}

		// ---- Name, class, Auto-BEM ----

		// Part row: renames the part (files, classes, slug). Element: sets its Structure name,
		// stored as WordPress's block name ("metadata":{"name"}) in the hidden marker, not in the HTML.
		name( entry, value ) {
			return this.run( async () => {
				const name = String( value || '' ).trim();

				if ( entry.isPart ) {
					const slug = BlockActions.slug( name );

					if ( ! slug || slug === entry.label ) {
						return false;
					}

					await this.app.renamePart( entry.label, slug );
					this.app.onDone( entry.file, entry.line );
					return true;
				}

				if ( ! ( await this.app.openFile( entry.file ) ) ) {
					return false;
				}

				const text = this.pane().value();
				const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );

				if ( ! node ) {
					return false;
				}

				const attrs = { ...node.attrs };
				const metadata = { ...( attrs.metadata || {} ) };

				if ( name ) {
					metadata.name = name;
				} else {
					delete metadata.name;
				}

				if ( Object.keys( metadata ).length ) {
					attrs.metadata = metadata;
				} else {
					delete attrs.metadata;
				}

				const marker = ds.BlockSync.marker( node.name, attrs, node.selfClosing );
				this.pane().replaceText( text.slice( 0, node.start ) + marker + text.slice( node.openEnd ) );
				await this.pane().saveFile();
				this.app.onDone( entry.file, entry.line );
				return true;
			} );
		}

		// Sets or changes an element's BEM class. A new class goes on this element only; changing
		// a class renames every copy in the file and its rules in the part's styles.
		setClass( entry, value ) {
			return this.run( async () => {
				const cls = String( value || '' ).trim().replace( /^\./, '' );

				if ( cls === entry.cls ) {
					return false;
				}

				if ( ! BlockActions.NAME.test( cls ) ) {
					this.app.onMessage( 'Use a BEM class: block, block__element or block--modifier (lowercase).' );
					return false;
				}

				if ( entry.owns ) {
					return this.setPartClass( entry, cls );
				}

				if ( ! ( await this.app.openFile( entry.file ) ) ) {
					return false;
				}

				const html = this.pane();
				const text = html.value();

				if ( entry.cls ) {
					html.replaceText( BlockActions.renameInHtml( text, entry.cls, cls ) );

					const styles = await this.app.styles( entry.file );

					if ( styles ) {
						styles.replaceText( BlockActions.renameInScss( styles.value(), entry.cls, cls ) );
						await styles.saveFile();
					}
				} else {
					const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );
					const edit = node ? BlockActions.addClass( text, node, cls ) : null;

					if ( ! edit ) {
						this.app.onMessage( 'This element has no HTML tag to put a class on.' );
						return false;
					}

					html.replaceText( ds.BlockSync.apply( text, [ edit ] ) );
				}

				await html.saveFile();
				this.app.onDone( entry.file, entry.line );
				return true;
			} );
		}

		// Auto-BEM on a section: the section gets the block class (the part's name, or its own
		// name), every named element inside without a class gets block__name, and the part's
		// styles get an empty rule for each. Elements without a name, or with a class already,
		// are left alone, so running it again later only adds what is new.
		autoBem( entry ) {
			return this.run( async () => {
				const file = entry.isPart ? entry.label : entry.file;
				// A component's outer element is named after the component when it has no name.
				const own = entry.isTop && this.app.isComponent( entry.file ) ? entry.file : '';
				const block = BlockActions.slug( entry.isPart ? entry.label : entry.cls || entry.label || own );

				if ( ! block ) {
					this.app.onMessage( 'Name the section first: its name becomes the block class.' );
					return false;
				}

				if ( ! ( await this.app.openFile( file ) ) ) {
					return false;
				}

				const text = this.pane().value();
				const nodes = ds.BlockParser.parse( text );
				// A part whose element the template draws: the whole file is inside it.
				const root = entry.owns ? { children: nodes, virtual: true } : entry.isPart ? ( nodes.length === 1 ? nodes[ 0 ] : null ) : ds.BlockParser.findLine( nodes, entry.line );

				if ( ! root ) {
					this.app.onMessage( 'Auto-BEM needs the part to have one outer element.' );
					return false;
				}

				const has = ( node ) => ( node.virtual ? entry.cls : BlockActions.htmlClass( text, node ) );
				const rootClass = has( root ) || block;
				const base = BlockActions.base( rootClass );
				const edits = [];
				const added = [];
				let unnamed = 0;

				if ( ! has( root ) ) {
					if ( ! root.virtual ) {
						edits.push( BlockActions.addClass( text, root, rootClass ) );
					}

					added.push( rootClass );
				}

				ds.BlockSync.walk( root.children, ( node ) => {
					if ( has( node ) ) {
						return true;
					}

					if ( ! node.label ) {
						unnamed++;
						return true;
					}

					const cls = base + '__' + BlockActions.slug( node.label );
					const edit = BlockActions.addClass( text, node, cls );

					if ( edit ) {
						edits.push( edit );
						added.push( cls );
					}

					return true;
				} );

				const unique = [ ...new Set( added ) ];

				const templateClass = root.virtual && ! entry.cls ? rootClass : '';

				if ( ! edits.length && ! templateClass ) {
					this.app.onMessage( unnamed ? 'Nothing to do: name the elements first (' + unnamed + ' without a name).' : 'Every element already has a class.' );
					return false;
				}

				this.pane().replaceText( ds.BlockSync.apply( text, edits.filter( Boolean ) ) );

				const styles = await this.app.styles( file );

				if ( styles ) {
					styles.replaceText( BlockActions.addRules( styles.value(), base, unique ) );
					await styles.saveFile();
				}

				await this.pane().saveFile();

				// The block class goes on the template part (the template draws the element).
				if ( templateClass && ! ( await this.markerAttrs( entry, ( attrs ) => ( { ...attrs, className: templateClass } ) ) ) ) {
					return false;
				}

				this.app.onDone( entry.file, entry.line );
				this.app.onMessage( 'Auto-BEM: ' + unique.length + ' class' + ( unique.length === 1 ? '' : 'es' ) + ' added' + ( unnamed ? ', ' + unnamed + ' unnamed element' + ( unnamed === 1 ? '' : 's' ) + ' skipped.' : '.' ), false );
				return true;
			} );
		}

		// A part whose element the template draws: its class is the template part's className.
		// Renaming also renames the part's elements (hero__title...) in its file and its styles.
		async setPartClass( entry, cls ) {
			if ( ! entry.cls ) {
				const done = await this.markerAttrs( entry, ( attrs ) => ( { ...attrs, className: cls } ) );

				if ( done ) {
					this.app.onDone( entry.file, entry.line );
				}

				return done;
			}

			if ( ! ( await this.app.openFile( entry.file ) ) ) {
				return false;
			}

			this.pane().replaceText( BlockActions.renameInHtml( this.pane().value(), entry.cls, cls ) );
			await this.pane().saveFile();

			if ( await this.app.openFile( entry.label ) ) {
				this.pane().replaceText( BlockActions.renameInHtml( this.pane().value(), entry.cls, cls ) );
				await this.pane().saveFile();
			}

			const styles = await this.app.styles( entry.label );

			if ( styles ) {
				styles.replaceText( BlockActions.renameInScss( styles.value(), entry.cls, cls ) );
				await styles.saveFile();
			}

			this.app.onDone( entry.file, entry.line );
			return true;
		}

		// Changes the attributes of the block at entry.file / entry.line (no queue: used inside run).
		async markerAttrs( entry, change ) {
			if ( ! ( await this.app.openFile( entry.file ) ) ) {
				return false;
			}

			const text = this.pane().value();
			const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), entry.line );

			if ( ! node ) {
				return false;
			}

			this.pane().replaceText( text.slice( 0, node.start ) + ds.BlockSync.marker( node.name, change( { ...node.attrs } ), node.selfClosing ) + text.slice( node.openEnd ) );
			await this.pane().saveFile();
			return true;
		}

		// The first own (not WordPress) class on a block's HTML tag, read from the HTML itself.
		static htmlClass( text, node ) {
			const open = node.selfClosing ? null : text.slice( node.openEnd ).match( /^\s*<[a-zA-Z][\w-]*([^>]*)>/ );
			return open ? ds.BlockSync.classOf( open[ 1 ] ).split( ' ' )[ 0 ] : '';
		}

		// "Lead text" -> "lead-text".
		static slug( name ) {
			return String( name || '' )
				.toLowerCase()
				.replace( /[^a-z0-9]+/g, '-' )
				.replace( /^-+|-+$/g, '' )
				.replace( /^[^a-z]+/, '' );
		}

		// An edit that adds a class to a block's own HTML tag, or null if it has none.
		static addClass( text, node, cls ) {
			const open = text.slice( node.openEnd ).match( /^(\s*<[a-zA-Z][\w-]*)([^>]*)>/ );

			if ( node.selfClosing || ! open ) {
				return null;
			}

			const at = node.openEnd + open[ 1 ].length;
			const attrs = open[ 2 ];
			const existing = attrs.match( /(\sclass=")([^"]*)"/ );

			if ( existing ) {
				const from = at + existing.index + existing[ 1 ].length;
				const list = existing[ 2 ];
				return { from, to: from + list.length, text: ( list ? list + ' ' : '' ) + cls };
			}

			return { from: at, to: at, text: ' class="' + cls + '"' };
		}

		// Adds empty nested rules for new classes to the block's rule (made if missing).
		static addRules( scss, base, classes ) {
			const missing = classes.filter( ( cls ) => ! ds.ScssLocator.find( scss, cls ) );
			const elements = missing.filter( ( cls ) => cls !== base ).map( ( cls ) => cls.slice( base.length ) );
			const nested = elements.map( ( tail ) => '\t&' + tail + ' {\n\t}\n' ).join( '\n' );
			const start = scss.search( new RegExp( '(^|\\n)\\.' + base.replace( /[-]/g, '\\-' ) + '\\s*\\{' ) );

			if ( start < 0 ) {
				return scss.replace( /\s*$/, '' ) + ( scss.trim() ? '\n\n' : '' ) + '.' + base + ' {\n' + nested + '}\n';
			}

			if ( ! nested ) {
				return scss;
			}

			// The closing brace of .base { ... }.
			let depth = 0;

			for ( let i = scss.indexOf( '{', start ); i < scss.length; i++ ) {
				if ( scss[ i ] === '{' ) {
					depth++;
				} else if ( scss[ i ] === '}' && --depth === 0 ) {
					const before = scss.slice( 0, i ).replace( /\s*$/, '' );
					return before + '\n\n' + nested + scss.slice( i );
				}
			}

			return scss;
		}

		// The class and its modifiers (and, for a block, its elements) in class="" and "className".
		static renameInHtml( text, old, name ) {
			const swap = ( list ) => list.split( /(\s+)/ ).map( ( token ) => BlockActions.swapClass( token, old, name ) ).join( '' );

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
