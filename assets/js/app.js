( function ( ds ) {
	'use strict';

	// Which bottom pane a single file goes to.
	const SLOT_FOR_EXTENSION = { html: 'html', json: 'html', scss: 'scss', css: 'scss', js: 'js' };
	const THEME = 'themes/desk-theme/';

	// Joins the parts together. Each part does one job; this class only connects them.
	class Studio {
		constructor( root ) {
			this.root = root;
			this.config = window.DeskStudioConfig;
			this.lastSig = null;
			this.busy = false;
			this.source = null; // what is open: { kind: 'part'|'template'|'file', name }
			this.page = null; // the template shown in the Structure panel

			this.layout = new ds.Layout( root );
			this.canvas = new ds.Canvas( root.querySelector( '#ds-frame' ), this.config.siteUrl );
			this.sidePanels = new ds.SidePanels( root, 'structure' );
			this.watcher = new ds.Watcher( () => this.refresh() );

			this.editors = new ds.EditorPanels( root, this.config, this.layout, {
				onSaved: ( path, compile ) => this.afterSave( path, compile ),
				onHtmlChange: ( text ) => this.htmlChanged( text ),
			} );

			this.structure = new ds.StructureTree( root.querySelector( '#ds-structure' ), root.querySelector( '#ds-structure-title' ), {
				onSelect: ( hit ) => this.selectNode( hit ),
				loadPart: async ( slug ) => ( await ds.Api.readFile( THEME + 'parts/' + slug + '.html' ) ).content,
			} );

			this.tree = new ds.FileTree( root.querySelector( '#ds-tree' ), ( path ) => this.openFile( path ) );
			this.parts = new ds.PartList( root.querySelector( '#ds-parts' ), root.querySelector( '#ds-new-part' ), ( part, compile ) => this.openPart( part, compile ) );
			this.templates = new ds.TemplateList( root.querySelector( '#ds-templates' ), root.querySelector( '#ds-new-template' ), {
				parts: this.parts,
				onOpenTemplate: ( template ) => this.openTemplate( template ),
				onOpenPart: ( part ) => this.openPart( part ),
			} );

			this.bindChrome();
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
				this.parts.load().catch( failed( this.root.querySelector( '#ds-parts' ) ) ),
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
			}
		}

		setActive( { part, template, file } ) {
			this.parts.setActive( part || null );
			this.templates.setActive( template ? 'tpl:' + template : part ? 'part:' + part : null );
			this.tree.setActive( file || null );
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
			this.setActive( { part: part.name } );
			this.editors.pane( 'scss' ).reportCompile( compile, '' );
			this.root.querySelector( '#ds-page-title' ).textContent = part.name;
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
			this.setActive( { template: template.slug } );
			this.root.querySelector( '#ds-page-title' ).textContent = template.title;
			this.canvas.navigate( template.preview );
			this.page = template;
			this.structure.setTemplate( this.editors.pane( 'html' ).value(), template.title );
			return true;
		}

		async openFile( path ) {
			const slot = SLOT_FOR_EXTENSION[ path.split( '.' ).pop().toLowerCase() ] || 'html';

			if ( ! ( await this.editors.open( slot, path, { reveal: true } ) ) ) {
				return false;
			}

			this.source = { kind: 'file', name: path.split( '/' ).pop() };
			this.setActive( { file: path } );
			return true;
		}

		// A row in the Structure panel was clicked. The panel keeps showing the page; the row is
		// highlighted, the file it lives in opens, the HTML goes to its line and the Styles pane
		// goes to its rule. Panes the user closed stay closed.
		async selectNode( { line, cls, partSlug } ) {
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

			this.editors.pane( 'html' ).goToLine( line );

			if ( partSlug && cls ) {
				this.editors.pane( 'scss' ).goToRule( cls );
			}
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

				const changed = await this.editors.checkDisk();
				const build = await ds.Api.compile();

				this.editors.pane( 'scss' ).reportCompile( build, '' );

				await Promise.all( [ this.tree.load(), this.parts.load() ] );
				await this.templates.load();
				this.setActive( this.activeKeys() );

				await this.reloadPage();

				// The compile above may have written main.css, which changes the fingerprint again.
				this.lastSig = ( await ds.Api.state() ).sig;
				this.canvas.reload();
			} catch ( error ) {
				// Try again on the next change.
			} finally {
				this.busy = false;
			}
		}

		// The template may have changed on disk (Claude edited it): read it again for the Structure panel.
		async reloadPage() {
			const html = this.editors.pane( 'html' );

			if ( ! this.page || ( html.dirty && this.source && this.source.kind === 'template' ) ) {
				return;
			}

			try {
				const file = await ds.Api.readFile( this.page.file );

				this.structure.setTemplate( file.content, this.page.title );
				this.structure.forgetParts();
			} catch ( error ) {
				// Keep what is shown.
			}
		}

		activeKeys() {
			if ( ! this.source ) {
				return {};
			}

			return {
				part: this.source.kind === 'part' ? this.source.name : null,
				template: this.source.kind === 'template' ? ( this.templates.items.find( ( t ) => t.title === this.source.name ) || {} ).slug : null,
				file: this.tree.active,
			};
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

			// Settings modal (Design: colors and fonts).
			const design = new ds.DesignPanel( root.querySelector( '#ds-design' ), () => {
				this.watcher.mute();
				this.canvas.refreshStyles();
				this.lastSig = null;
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
