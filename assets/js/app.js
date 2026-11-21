( function ( ds ) {
	'use strict';

	const THEME = 'themes/desk-theme/';

	// Joins the parts together. Each part does one job; this class only connects them.
	class Studio {
		constructor( root ) {
			this.root = root;
			this.config = window.DeskStudioConfig;
			this.lastSig = null;
			this.busy = false;
			this.source = null; // what the bottom panes show: { kind: 'part'|'template', name }
			this.page = null; // the template shown in the Structure panel

			this.layout = new ds.Layout( root );
			this.canvas = new ds.Canvas( root.querySelector( '#ds-frame' ), this.config.siteUrl );
			this.sidePanels = new ds.SidePanels( root, 'structure' );
			this.watcher = new ds.Watcher( () => this.refresh() );

			// Suggestions in the Styles pane: the open part's classes, design tokens, CSS.
			this.hints = new ds.ScssHints( { classes: () => this.partClasses() } );

			this.editors = new ds.EditorPanels( root, this.config, this.layout, {
				hints: this.hints,
				onSaved: ( path, compile ) => this.afterSave( path, compile ),
				onHtmlChange: ( text ) => this.htmlChanged( text ),
			} );

			this.structure = new ds.StructureTree( root.querySelector( '#ds-structure' ), root.querySelector( '#ds-structure-title' ), {
				onSelect: ( hit ) => {
					this.picker.mark( this.structure.pathOf( hit.key ) );
					this.selectNode( hit, false );
				},
				loadPart: ( slug ) => this.textOf( THEME + 'parts/' + slug + '.html' ),
				onMove: ( source, target, position ) => this.actions.move( source, target, position ),
				canMove: ( source, target, position ) => this.actions.moveProblem( source, target, position ),
				onDelete: ( entry ) => this.actions.remove( entry ),
				onName: ( entry, value ) => this.actions.name( entry, value ),
				onClass: ( entry, value ) => this.actions.setClass( entry, value ),
				onAutoBem: ( entry ) => this.actions.autoBem( entry ),
			} );

			// Insert, move, name, class, Auto-BEM and delete. Each saves the files it changed.
			this.actions = new ds.BlockActions( {
				editors: this.editors,
				structure: this.structure,
				app: {
					openFile: ( file ) => this.openSource( file ),
					onDone: ( file, line ) => this.afterEdit( file, line ),
					onMessage: ( message, isError = true ) => this.editors.pane( 'html' ).setStatus( message, isError ),
					partNames: () => new Set( this.parts.items.map( ( part ) => part.name ) ),
					createPart: ( name ) => this.createPart( name ),
					renamePart: ( from, to ) => this.renamePart( from, to ),
					offerPartDelete: ( name ) => this.offerPartDelete( name ),
					styles: ( file ) => this.stylesFor( file ),
				},
			} );

			// The Selected panel: tag, text, link, image and aria-label of the selected element.
			this.propsTarget = null;
			this.props = new ds.PropsPanel( root.querySelector( '#ds-props' ), {
				onChange: ( changes ) => this.changeElement( changes ),
				chooseImage: () => this.chooseImage(),
			} );

			// Click-to-select on the canvas: the same as clicking that element's Structure row.
			this.picker = new ds.CanvasPicker( this.canvas, {
				resolve: ( path ) => this.structure.resolvePath( path ),
				onDelete: () => this.actions.remove( this.structure.selectedEntry() ),
				onPick: ( key ) => {
					const hit = this.structure.selectKey( key );

					if ( hit ) {
						this.selectNode( hit, false );
					}
				},
			} );

			// Full-screen views. Each has its own editor, separate from the bottom panes.
			const onSaved = ( path, compile ) => this.afterSave( path, compile );
			const view = ( name ) => root.querySelector( '.ds-view[data-view="' + name + '"] .ds-view__editor' );

			this.templateView = new ds.FileView( view( 'templates' ), this.config.editors, onSaved );
			this.fileView = new ds.FileView( view( 'artefacts' ), this.config.editors, onSaved );

			this.tree = new ds.FileTree( root.querySelector( '#ds-tree' ), ( path ) => this.openFile( path ) );
			this.parts = new ds.PartStore();
			this.templates = new ds.TemplateList( root.querySelector( '#ds-templates' ), {
				parts: this.parts,
				onOpenTemplate: ( template ) => this.editInStudio( template ),
				onOpenPart: ( part ) => this.showPart( part ),
				onEditInStudio: ( template ) => this.editInStudio( template ),
				onDelete: ( card ) => this.deleteTemplate( card ),
				onRename: ( card, to ) => this.renameTemplate( card, to ),
				onCreatePage: ( key ) => this.createPage( key ),
			} );

			// Content hub: post types and fields. A change reloads the Templates canvas (new templates).
			this.contentHub = new ds.ContentHub( root.querySelector( '#ds-hub-nav' ), root.querySelector( '#ds-hub-main' ), {
				onChanged: () => this.templates.load().catch( () => {} ),
			} );

			this.bindChrome();

			this.views = new ds.ViewScreens( root, this.sidePanels, ( name ) => {
				if ( name === 'content' ) {
					this.contentHub.load();
				} else {
					( name === 'templates' ? this.templateView : this.fileView ).refresh();
				}
			} );
			// The canvas follows unsaved edits as you type (files change only on Ctrl+S).
			this.live = new ds.LivePreview( {
				canvas: this.canvas,
				onStyleError: ( message ) => this.styleError( message ),
			} );
			ds.EditorPane.onEdit = ( path ) => this.live.edited( path );
			this.live.reset().finally( () => this.canvas.load() );
			this.start();
			this.refresh();
		}

		async start() {
			const failed = ( element ) => ( error ) => {
				element.textContent = error.message || 'Could not load.';
			};

			await Promise.all( [
				this.tree.load().catch( ( error ) => this.tree.showError( error.message || 'Could not load files.' ) ),
				this.parts.load().catch( () => {} ),
			] );

			await this.templates.load().catch( failed( this.root.querySelector( '#ds-templates' ) ) );

			// Start on the home template so the Structure panel has something to show.
			const home = this.templates.find( 'index' ) || this.templates.items[ 0 ];

			// The bottom panes stay empty until something is clicked (the template alone is only hidden markers).
			if ( home ) {
				this.openTemplate( home, false );
			}
		}

		// ---- Opening things ----

		// Typing in the HTML pane: keep the Structure panel in step.
		htmlChanged( text ) {
			if ( ! this.source ) {
				return;
			}

			if ( this.source.kind === 'template' && this.page ) {
				this.structure.showSoon( text, this.page.title );
			} else if ( this.source.kind === 'part' ) {
				this.structure.updatePartSoon( this.source.name, text );
				this.updateStyleLock();
			}
		}

		async openPart( part, compile, highlight = true ) {
			const slots = this.config.slots;
			const results = await Promise.all(
				slots.map( ( slot ) => {
					const path = part.files[ slot ];

					if ( path ) {
						return this.editors.open( slot, path );
					}

					this.editors.pane( slot ).clear( 'No file for this part' );
					return true;
				} )
			);

			if ( ! results.every( Boolean ) ) {
				return false;
			}

			this.source = { kind: 'part', name: part.name };
			this.editors.pane( 'scss' ).reportCompile( compile, '' );
			this.updateStyleLock();
			if ( highlight ) {
				this.structure.highlightPart( part.name );
			}

			return true;
		}

		// show: false loads the template into the canvas and Structure only; the bottom panes stay empty.
		async openTemplate( template, show = true ) {
			let text;

			if ( show ) {
				if ( ! ( await this.editors.open( 'html', template.file, { reveal: true } ) ) ) {
					return false;
				}

				this.editors.pane( 'scss' ).clear( 'Templates have no styles. Style the parts they use.' );
				this.editors.pane( 'js' ).clear( 'Templates have no script.' );
				this.source = { kind: 'template', name: template.title };
				text = this.editors.pane( 'html' ).value();
			} else {
				try {
					text = await this.textOf( template.file );
				} catch ( error ) {
					return false;
				}

				this.editors.pane( 'html' ).clear( 'Click an element in Structure or on the canvas to edit it.' );
				this.editors.pane( 'scss' ).clear( '' );
				this.editors.pane( 'js' ).clear( '' );
				this.source = null;
			}

			if ( template.preview !== this.canvas.url ) {
				this.picker.clear();
			}

			this.canvas.navigate( template.preview );
			this.page = template;
			this.structure.setTemplate( text, template.title );
			return true;
		}

		// Makes sure the HTML pane shows this file: '' = the page's template, otherwise a part slug.
		async openSource( file ) {
			const html = this.editors.pane( 'html' );

			if ( file === '' ) {
				if ( ! this.page ) {
					return false;
				}

				return html.path === this.page.file || this.openTemplate( this.page );
			}

			const part = this.parts.find( file );

			if ( ! part ) {
				return false;
			}

			return html.path === part.files.html || this.openPart( part, undefined, false );
		}

		// A file's text: the HTML pane's buffer when it has one (unsaved changes included), else disk.
		async textOf( path ) {
			const html = this.editors.pane( 'html' );

			if ( html.buffers.has( path ) ) {
				return html.valueOf( path );
			}

			return ( await ds.Api.readFile( path ) ).content;
		}

		// The Styles pane showing this part's SCSS, or null (templates have no styles).
		async stylesFor( file ) {
			const part = file ? this.parts.find( file ) : null;
			const pane = this.editors.pane( 'scss' );

			if ( ! part || ! part.files.scss || ! ( await pane.open( part.files.scss ) ) ) {
				return null;
			}

			return pane;
		}

		// A new section: its own part (three files) made by the server.
		async createPart( name ) {
			await ds.Api.createComponent( name );
			await this.parts.load();
		}

		// Renames a part on disk (files, classes, slug in templates). Its open files are saved first,
		// so nothing is lost, then dropped from the panes and opened again under the new name.
		async renamePart( from, to ) {
			const part = this.parts.find( from );
			const paths = part ? Object.values( part.files ).filter( Boolean ) : [];

			if ( this.page ) {
				paths.push( this.page.file );
			}

			for ( const pane of ds.EditorPane.all ) {
				for ( const path of paths ) {
					if ( pane.buffers.has( path ) && ! ( await pane.saveFile( path ) ) ) {
						throw new Error( 'Save ' + path.split( '/' ).pop() + ' first.' );
					}
				}
			}

			await ds.Api.renameComponent( from, to );

			if ( part ) {
				Object.values( part.files ).filter( Boolean ).forEach( ( path ) => ds.EditorPane.forgetAll( path ) );
			}

			if ( this.source && this.source.kind === 'part' && this.source.name === from ) {
				this.source = null;
			}

			await this.parts.load();
			await ds.EditorPane.checkAll();
			this.structure.partCache.delete( from );
			await this.reloadPage();
			this.watcher.mute();
			this.canvas.reload();
		}

		// After an insert, move, rename or delete: redraw Structure and select the result.
		async afterEdit( file, line ) {
			if ( file === '' ) {
				window.clearTimeout( this.structure.timer );
				this.structure.setTemplate( await this.textOf( this.page.file ), this.page.title );
			} else {
				const part = this.parts.find( file );

				if ( part ) {
					this.structure.updatePart( file, await this.textOf( part.files.html ) );
				}
			}

			await this.structure.loadParts( this.structure.nodes );

			const hit = this.structure.selectAt( file, line );

			if ( hit ) {
				this.picker.mark( this.structure.pathOf( hit.key ), false );
				await this.selectNode( hit );
			} else {
				this.picker.clear();
				this.showProps( '' );
			}

			this.updateStyleLock();
		}

		// ---- Selected panel ----

		// A file key ('' = the page's template, else a part slug) -> its path.
		pathFor( file ) {
			if ( file === '' ) {
				return this.page ? this.page.file : '';
			}

			const part = this.parts.find( file );
			return part ? part.files.html : '';
		}

		// Shows the Selected panel for a Structure row. A part row edits its outer element.
		async showProps( key ) {
			const entry = key ? this.structure.byKey.get( key ) : null;

			if ( ! entry ) {
				this.propsTarget = null;
				this.props.clear();
				return;
			}

			const target = entry.isPart ? entry.outer : { file: entry.file, line: entry.line };
			let info = null;

			if ( target && this.pathFor( target.file ) ) {
				const text = await this.textOf( this.pathFor( target.file ) );
				info = ds.ElementMarkup.info( text, ds.BlockParser.findLine( ds.BlockParser.parse( text ), target.line ) );
			}

			this.propsTarget = target ? { target, select: { file: entry.file, line: entry.line } } : null;
			this.props.show( entry, info );
		}

		changeElement( changes ) {
			if ( this.propsTarget ) {
				this.actions.updateElement( this.propsTarget.target, this.propsTarget.select, changes );
			}
		}

		// WordPress's Media Library, for one image. Resolves to { id, url, alt } or null.
		chooseImage() {
			return new Promise( ( resolve ) => {
				if ( ! window.wp || ! wp.media ) {
					resolve( null );
					return;
				}

				const frame = wp.media( { title: 'Choose an image', library: { type: 'image' }, multiple: false, button: { text: 'Use this image' } } );
				let picked = null;

				frame.on( 'select', () => {
					const item = frame.state().get( 'selection' ).first().toJSON();
					picked = { id: item.id, url: item.url, alt: item.alt || '' };
				} );
				frame.on( 'close', () => window.setTimeout( () => resolve( picked ), 0 ) );
				frame.open();
			} );
		}

		// After a part row was deleted: if no page uses the part any more, offer to delete its files.
		async offerPartDelete( name ) {
			await this.parts.load();

			const part = this.parts.find( name );

			if ( ! part || part.used || [ 'header', 'footer' ].includes( name ) ) {
				return;
			}

			const files = Object.values( part.files ).filter( Boolean );
			const ask = [
				'No page uses "' + name + '" any more. Delete its files too?',
				'',
				...files,
				'',
				'Files you committed can be brought back from Git.',
			].join( '\n' );

			if ( ! window.confirm( ask ) ) {
				return;
			}

			try {
				await ds.Api.deleteComponent( name );
				files.forEach( ( path ) => ds.EditorPane.forgetAll( path ) );
				this.structure.partCache.delete( name );
				await this.parts.load();
				this.watcher.mute();
				this.canvas.refreshStyles();
			} catch ( error ) {
				this.editors.pane( 'html' ).setStatus( error.message || 'Could not delete the part.', true );
			}
		}

		// The open part's own classes (not WordPress's), in page order: its root class comes first.
		partClasses() {
			const part = this.source && this.source.kind === 'part' ? this.parts.find( this.source.name ) : null;
			const html = this.editors.pane( 'html' );

			if ( ! part || ! html.buffers.has( part.files.html ) ) {
				return [];
			}

			const list = [];

			for ( const match of html.valueOf( part.files.html ).matchAll( /\sclass="([^"]*)"/g ) ) {
				ds.BlockSync.classOf( ' class="' + match[ 1 ] + '"' )
					.split( ' ' )
					.filter( ( cls ) => cls && ! list.includes( cls ) )
					.forEach( ( cls ) => list.push( cls ) );
			}

			return list;
		}

		// A part without classes has nothing to style yet: the Styles pane stays locked until it has one.
		updateStyleLock() {
			const styles = this.editors.pane( 'scss' );

			if ( this.source && this.source.kind === 'part' && ! this.partClasses().length ) {
				styles.lock( 'Add a class to unlock CSS. Name the rows in Structure, then press Auto-BEM (wand) on the section, or give an element a class with #.' );
			} else {
				styles.unlock();
			}
		}

		// ---- Full-screen views: they only show code, the canvas and bottom panes stay put ----

		// The Templates view's code panel is only for header and footer (their real code and menu).
		// A template file is little more than hidden part markers, so a template card opens the canvas.
		showViewEditor( on ) {
			this.root.querySelector( '.ds-view[data-view="templates"] .ds-view__main' ).classList.toggle( 'has-editor', on );
		}

		// "Edit with Studio" on a Templates card: back to the canvas, which (with Structure) now
		// shows this template. The bottom panes start empty, as at start.
		async editInStudio( template ) {
			this.showViewEditor( false );
			this.templates.setActive( null );
			this.views.close();
			this.picker.clear();
			this.props.clear();
			await this.openTemplate( template, false );
		}

		// Templates canvas: delete a template file. Its buffers go; if the canvas showed it, back to Home.
		async deleteTemplate( card ) {
			if ( ! window.confirm( 'Delete ' + card.file.split( '/' ).pop() + '? Pages and posts in WordPress are not touched.' ) ) {
				return;
			}

			try {
				await ds.Api.deleteTemplate( card.slug );
			} catch ( error ) {
				window.alert( error.message || 'Could not delete the template.' );
				return;
			}

			ds.EditorPane.forgetAll( card.file );
			await this.templates.load();

			if ( this.page && this.page.slug === card.slug ) {
				const home = this.templates.find( 'index' );

				if ( home ) {
					await this.editInStudio( home );
				}
			}
		}

		// Templates canvas: rename a template file. Unsaved changes are saved first.
		// Errors go back to the rename dialog.
		async renameTemplate( card, to ) {
			for ( const pane of ds.EditorPane.all ) {
				if ( pane.buffers.has( card.file ) && ! ( await pane.saveFile( card.file ) ) ) {
					throw new Error( 'Save ' + card.file.split( '/' ).pop() + ' first.' );
				}
			}

			const template = await ds.Api.renameTemplate( card.slug, to );

			ds.EditorPane.forgetAll( card.file );
			await this.templates.load();

			if ( this.page && this.page.slug === card.slug ) {
				await this.openTemplate( template, false );
			}
		}

		// Templates canvas: add one of the real pages (template + the page in WordPress).
		async createPage( key ) {
			try {
				const template = await ds.Api.createPage( key );
				await this.templates.load();
				this.templates.setActive( 'tpl:' + template.slug );
			} catch ( error ) {
				window.alert( error.message || 'Could not add the page.' );
			}
		}

		// Header and footer: a tab for each of their files, plus Menu (the links of their menu).
		async showPart( part ) {
			const labels = { html: 'HTML', scss: 'Styles', js: 'Script' };
			const files = Object.keys( labels )
				.filter( ( type ) => part.files[ type ] )
				.map( ( type ) => ( { label: labels[ type ], path: part.files[ type ] } ) );

			files.push( {
				label: 'Menu',
				panel: () => new ds.MenuEditor( part.name, { onSaved: ( path ) => this.afterSave( path ) } ).el,
			} );

			if ( await this.templateView.show( files ) ) {
				this.templates.setActive( 'part:' + part.name );
				this.showViewEditor( true );
			}
		}

		async openFile( path ) {
			if ( await this.fileView.show( [ { label: path.split( '/' ).pop(), path } ] ) ) {
				this.tree.setActive( path );
			}
		}

		// A row in the Structure panel was clicked. The panel keeps showing the page; the row is
		// highlighted, the file it lives in opens, the HTML goes to its line and the Styles pane
		// goes to its rule. Panes the user closed stay closed.
		// focus: false keeps the keyboard where it was (Structure keys keep working).
		async selectNode( { line, htmlLine, cls, partSlug, key = '', index = 0, count = 1 }, focus = true ) {
			if ( partSlug ) {
				const open = this.source && this.source.kind === 'part' && this.source.name === partSlug;
				const part = this.parts.find( partSlug );

				if ( ! part || ( ! open && ! ( await this.openPart( part, undefined, false ) ) ) ) {
					return;
				}
			} else if ( this.page && ! ( this.source && this.source.kind === 'template' && this.source.name === this.page.title ) ) {
				if ( ! ( await this.openTemplate( this.page ) ) ) {
					return;
				}
			}

			this.editors.pane( 'html' ).goToLine( htmlLine || line, focus );

			const part = partSlug ? this.parts.find( partSlug ) : null;
			const styles = part && cls ? this.editors.pane( 'scss' ) : null;
			const stylesLine = styles && styles.goToRule( cls, false ) ? ds.ScssLocator.find( styles.value(), cls ) : 0;

			this.showProps( key );

			this.writeSelection( {
				page: this.page ? this.page.title : '',
				template: this.page ? this.page.file : '',
				file: part ? part.files.html : this.page ? this.page.file : '',
				line,
				cls,
				index,
				count,
				styles: part && part.files.scss ? part.files.scss : '',
				stylesLine,
			} );
		}

		// The note Claude reads to know what "this" means (plugins/desk-studio/.selection.md).
		writeSelection( data ) {
			ds.Api.saveSelection( data ).catch( () => {} );
		}

		// ---- Saving and changes on disk ----

		// A SCSS mistake while typing (live preview), or null when it is fixed. The canvas keeps
		// the last CSS that compiled.
		styleError( message ) {
			const pane = this.editors.pane( 'scss' );

			if ( message ) {
				pane.setStatus( 'SCSS error: ' + message, true );
			} else if ( pane.statusEl.textContent.startsWith( 'SCSS error' ) ) {
				pane.setStatus( '' );
			}
		}

		afterSave( path, compile ) {
			this.watcher.mute();
			this.live.saved( path );

			// Style changes swap the stylesheet. Block HTML is patched into the page in place.
			// Everything else (scripts, theme.json...) reloads the page, behind the shown one.
			if ( compile && compile.error ) {
				this.canvas.applyLiveCss();
			} else if ( /\.(scss|css)$/.test( path ) ) {
				this.canvas.refreshStyles();
			} else if ( /^themes\/desk-theme\/(parts|templates)\/[^/]+\.html$/.test( path ) ) {
				this.canvas.update().catch( () => this.canvas.reload() );
			} else {
				this.canvas.reload();
			}

			if ( /\.html$/.test( path ) ) {
				this.structure.forgetParts();
			}

			// The same file may be open in another editor (a view and a bottom pane). Bring it up to date.
			// If that was the template on the canvas, the Structure panel reads it again too.
			ds.EditorPane.checkAll().then( ( changed ) => {
				if ( changed && this.page && path === this.page.file ) {
					this.reloadPage();
				}
			} );

			ds.Api.state().then( ( result ) => {
				this.lastSig = result.sig;
			} ).catch( () => {} );
		}

		// Called by the watcher: did anything change on disk?
		async refresh() {
			if ( this.busy ) {
				return;
			}

			this.busy = true;

			try {
				const { sig } = await ds.Api.state();

				if ( sig === this.lastSig ) {
					return;
				}

				const first = this.lastSig === null;
				this.lastSig = sig;

				if ( first ) {
					// Files may have been added while Studio was closed (a new zip, a pull). Build once.
					const startup = await ds.Api.compile();

					if ( startup.compiled ) {
						this.lastSig = ( await ds.Api.state() ).sig;
						this.canvas.reload();
					}

					return;
				}

				await ds.EditorPane.checkAll();
				const build = await ds.Api.compile();

				this.editors.pane( 'scss' ).reportCompile( build, '' );

				await Promise.all( [ this.tree.load(), this.parts.load() ] );
				await this.templates.load();

				await this.reloadPage();
				this.hints.loadTokens();

				// The compile above may have written main.css, which changes the fingerprint again.
				this.lastSig = ( await ds.Api.state() ).sig;
				this.canvas.reload();
			} catch ( error ) {
				// Try again on the next change.
			} finally {
				this.busy = false;
			}
		}

		// The template may have changed on disk (Claude edited it): read it again for the Structure
		// panel. An open buffer of it (with any unsaved changes) wins over the disk.
		async reloadPage() {
			if ( ! this.page ) {
				return;
			}

			try {
				this.structure.setTemplate( await this.textOf( this.page.file ), this.page.title );
				this.structure.forgetParts();
			} catch ( error ) {
				// Keep what is shown.
			}
		}

		// ---- Buttons around the edges ----

		bindChrome() {
			const root = this.root;
			const claudeButton = root.querySelector( '#ds-toggle-claude' );
			const viewports = root.querySelector( '#ds-viewports' );
			const modal = root.querySelector( '#ds-settings' );

			new ds.CanvasResizer(
				root,
				root.querySelector( '#ds-stage' ),
				root.querySelector( '#ds-framewrap' ),
				root.querySelector( '#ds-canvas-size' ),
				() => viewports.querySelectorAll( 'button' ).forEach( ( b ) => b.classList.remove( 'is-active' ) )
			);

			const setClaude = ( open ) => {
				root.classList.toggle( 'no-claude', ! open );
				claudeButton.classList.toggle( 'is-active', open );
				this.layout.set( 'claude', open );
			};

			claudeButton.addEventListener( 'click', () => setClaude( root.classList.contains( 'no-claude' ) ) );
			setClaude( this.layout.get( 'claude', true ) !== false );

			viewports.addEventListener( 'click', ( event ) => {
				const button = event.target.closest( '[data-width]' );

				if ( button ) {
					viewports.querySelectorAll( 'button' ).forEach( ( other ) => other.classList.toggle( 'is-active', other === button ) );
					this.canvas.setWidth( button.dataset.width );
				}
			} );

			root.querySelector( '#ds-reload' ).addEventListener( 'click', () => this.canvas.reload() );
			const saveAll = root.querySelector( '#ds-save-all' );

			saveAll.addEventListener( 'click', () => ds.EditorPane.saveAll() );
			ds.EditorPane.onChanges = ( any ) => {
				saveAll.classList.toggle( 'has-changes', any );
				saveAll.title = any ? 'Save all changed files (Ctrl+S)' : 'Save all (Ctrl+S)';
			};
			new ds.BlockInserter( root.querySelector( '#ds-inserts' ), this.editors, this.actions );

			// Settings modal (Design: colors and fonts).
			const design = new ds.DesignPanel( root.querySelector( '#ds-design' ), () => {
				this.watcher.mute();
				this.canvas.refreshStyles();
				this.lastSig = null;
				this.hints.loadTokens();
			} );
			// The Claude terminal; Studio starts its helper (Settings > Claude, or the Start button).
			const terminal = new ds.Terminal(
				root.querySelector( '#ds-terminal' ),
				root.querySelector( '#ds-term-status' ),
				root.querySelector( '#ds-term-connect' )
			);
			const site = new ds.SiteSettings( root.querySelector( '#ds-site' ) );
			const claude = new ds.ClaudeSettings( root.querySelector( '#ds-claude-settings' ), terminal );
			const panels = { design, site, claude };
			const closeSettings = () => {
				modal.hidden = true;
			};

			// Settings tabs: Design, Site, Claude.
			const showTab = ( name ) => {
				modal.querySelectorAll( '[data-settings-tab]' ).forEach( ( tab ) => tab.classList.toggle( 'is-active', tab.dataset.settingsTab === name ) );
				modal.querySelectorAll( '[data-settings-panel]' ).forEach( ( panel ) => {
					panel.hidden = panel.dataset.settingsPanel !== name;
				} );
				panels[ name ].open();
			};

			modal.querySelectorAll( '[data-settings-tab]' ).forEach( ( tab ) => tab.addEventListener( 'click', () => showTab( tab.dataset.settingsTab ) ) );

			root.querySelector( '#ds-open-settings' ).addEventListener( 'click', () => {
				modal.hidden = false;
				showTab( 'design' );
			} );
			root.querySelector( '#ds-close-settings' ).addEventListener( 'click', closeSettings );
			modal.addEventListener( 'pointerdown', ( event ) => {
				if ( event.target === modal ) {
					closeSettings();
				}
			} );
			document.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Escape' && ! modal.hidden ) {
					event.preventDefault();
					closeSettings();
				}
			} );

		}
	}

	function start() {
		const root = document.getElementById( 'desk-studio' );

		if ( root ) {
			new Studio( root );
		}
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', start );
	} else {
		start();
	}
} )( window.DeskStudio );
