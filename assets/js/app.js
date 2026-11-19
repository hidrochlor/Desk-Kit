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
					styles: ( file ) => this.stylesFor( file ),
				},
			} );

			// Click-to-select on the canvas: the same as clicking that element's Structure row.
			this.picker = new ds.CanvasPicker( root.querySelector( '#ds-frame' ), {
				resolve: ( path ) => this.structure.resolvePath( path ),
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
			this.templates = new ds.TemplateList( root.querySelector( '#ds-templates' ), root.querySelector( '#ds-new-template' ), {
				parts: this.parts,
				onOpenTemplate: ( template ) => this.showTemplate( template ),
				onOpenPart: ( part ) => this.showPart( part ),
			} );

			this.bindChrome();

			this.views = new ds.ViewScreens( root, this.sidePanels, ( name ) => ( name === 'templates' ? this.templateView : this.fileView ).refresh() );
			this.canvas.load();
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

			if ( home ) {
				this.openTemplate( home );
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

		async openTemplate( template ) {
			if ( ! ( await this.editors.open( 'html', template.file, { reveal: true } ) ) ) {
				return false;
			}

			this.editors.pane( 'scss' ).clear( 'Templates have no styles. Style the parts they use.' );
			this.editors.pane( 'js' ).clear( 'Templates have no script.' );

			this.source = { kind: 'template', name: template.title };
			if ( template.preview !== this.canvas.url ) {
				this.picker.clear();
			}

			this.canvas.navigate( template.preview );
			this.page = template;
			this.structure.setTemplate( this.editors.pane( 'html' ).value(), template.title );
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
			}

			this.updateStyleLock();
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

		async showTemplate( template ) {
			if ( await this.templateView.show( [ { label: template.title, path: template.file } ] ) ) {
				this.templates.setActive( 'tpl:' + template.slug );
			}
		}

		// Header and footer: a tab for each of their files.
		async showPart( part ) {
			const labels = { html: 'HTML', scss: 'Styles', js: 'Script' };
			const files = Object.keys( labels )
				.filter( ( type ) => part.files[ type ] )
				.map( ( type ) => ( { label: labels[ type ], path: part.files[ type ] } ) );

			if ( await this.templateView.show( files ) ) {
				this.templates.setActive( 'part:' + part.name );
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
		async selectNode( { line, htmlLine, cls, partSlug, index = 0, count = 1 }, focus = true ) {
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

		afterSave( path, compile ) {
			this.watcher.mute();

			if ( ! ( compile && compile.error ) ) {
				// Style changes swap the stylesheet. Everything else reloads the page.
				if ( /\.(scss|css)$/.test( path ) ) {
					this.canvas.refreshStyles();
				} else {
					this.canvas.reload();
				}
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
			const closeSettings = () => {
				modal.hidden = true;
			};

			root.querySelector( '#ds-open-settings' ).addEventListener( 'click', () => {
				modal.hidden = false;
				design.open();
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

			new ds.Terminal(
				root.querySelector( '#ds-terminal' ),
				root.querySelector( '#ds-term-status' ),
				root.querySelector( '#ds-term-connect' )
			);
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
