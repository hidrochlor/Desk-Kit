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
				onAddToChat: () => this.chat && this.chat.act( 'selected' ),
				componentTitle: ( name ) => this.componentTitle( name ),
			} );

			// Component copies show as <Title /> in the HTML pane.
			ds.BlockMarkers.componentTitle = ( name ) => this.componentTitle( name );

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
					isComponent: ( name ) => this.parts.isComponent( name ),
					loopType: () => this.loopType(),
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

			this.tree = new ds.FileTree(
				root.querySelector( '#ds-tree' ),
				( path ) => this.openFile( path ),
				( path, line ) => this.openFile( path, line )
			);
			this.parts = new ds.PartStore();

			// Components: build once, insert copies, each with its own values.
			this.componentPanel = new ds.ComponentPanel( root.querySelector( '#ds-components' ), root.querySelector( '#ds-comp-new' ), this.parts, {
				onEdit: ( component ) => this.openComponent( component ),
				onInsert: ( name ) => {
					this.editors.reveal( 'html' );
					this.actions.insertComponent( name );
				},
				onBack: () => this.backToPage(),
				onChanged: () => this.componentsChanged(),
			} );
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
				// An image rename rewrote theme files: panes, Structure and the canvas catch up.
				onFiles: () => this.refresh(),
				onChanged: () => {
					this.typeCache = null;
					this.templates.load().catch( () => {} );
				},
			} );

			// Design: colors and fonts. Saving writes theme.json and _tokens.scss, and the Styles
			// pane's suggestions pick up the new names. The canvas reloads (behind the page on show): font files reach the page through
			// WordPress's @font-face from theme.json, not through main.css.
			this.designView = new ds.DesignView( root.querySelector( '.ds-view[data-view="design"]' ), {
				themeUrl: this.config.themeUrl,
				onSaved: () => {
					this.watcher.mute();
					this.canvas.reload();
					this.lastSig = null;
					this.hints.loadTokens();
				},
				// A size step swapped into SCSS files: open panes, Structure and the canvas catch up.
				onFiles: () => this.refresh(),
			} );

			this.bindChrome();

			this.views = new ds.ViewScreens( root, this.sidePanels, ( name ) => {
				if ( name === 'content' ) {
					this.contentHub.load();
				} else if ( name === 'design' ) {
					this.designView.open();
				} else {
					( name === 'templates' ? this.templateView : this.fileView ).refresh();
				}
			} );
			// Leaving Content while an image is being picked for the page cancels the pick.
			this.views.onClose = ( name ) => {
				if ( name === 'content' ) {
					this.contentHub.cancelChoosing();
				}
			};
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
			this.componentPanel.render();
			await this.postTypes(); // a new loop needs them straight away

			// Start on the template open last time (a reload keeps you on, say, the Cars archive),
			// else the home template, so the Structure panel has something to show.
			const last = this.layout.get( 'template', '' );
			const home = ( last && this.templates.find( last ) ) || this.templates.find( 'index' ) || this.templates.items[ 0 ];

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
			} else if ( this.source.kind === 'part' && this.page && this.page.component === this.source.name ) {
				// The component being edited: it is the whole tree.
				this.structure.showSoon( text, this.pageTitle() );
				this.updateStyleLock();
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
			this.layout.set( 'template', template.slug );
			this.componentPanel.setEditing( '' );
			this.structure.setTemplate( text, template.title, '' );
			return true;
		}

		// ---- Components ----

		componentTitle( name ) {
			const component = this.parts.find( name );
			return component && component.title ? component.title : ds.StructureTree.words( name || 'component' );
		}

		// Edits a component on its own: the canvas shows only it (default values), Structure shows
		// its tree, the bottom panes its files, the Components panel its name and properties.
		async openComponent( component ) {
			if ( ! this.page || ! this.page.component ) {
				this.lastPage = this.page;
			}

			const page = {
				component: component.name,
				slug: 'component-' + component.name,
				title: component.title,
				file: component.files.html,
				preview: this.config.siteUrl + '&desk-component=' + encodeURIComponent( component.name ),
			};
			let text;

			try {
				text = await this.textOf( page.file );
			} catch ( error ) {
				return false;
			}

			this.picker.clear();
			this.props.clear();
			this.page = page;
			this.canvas.navigate( page.preview );
			this.structure.setTemplate( text, this.pageTitle(), component.name );
			await this.openPart( component, undefined, false );
			this.componentPanel.setEditing( component.name );
			return true;
		}

		pageTitle() {
			return this.page && this.page.component ? 'Component: ' + this.componentTitle( this.page.component ) : this.page ? this.page.title : '';
		}

		// From a component back to the page that was open before (Home if none).
		backToPage() {
			const page = this.lastPage || this.templates.find( 'index' );

			this.lastPage = null;
			this.componentPanel.setEditing( '' );

			if ( page ) {
				this.openTemplate( page, false );
			}
		}

		// The list or a component's properties changed: names in Structure and pills, and the
		// canvas (defaults draw the component).
		componentsChanged() {
			this.componentPanel.render();
			this.structure.render();

			if ( this.page && this.page.component ) {
				this.structure.setTemplate( this.editors.pane( 'html' ).valueOf( this.page.file ) || '', this.pageTitle(), this.page.component );
			}

			this.canvas.reload();
		}

		// Post types a loop can list: [ { value, label, fields } ]. fresh: read them again (a type
		// or its fields may have been made since, in the Content hub or by Claude in the files).
		async postTypes( fresh = false ) {
			if ( ! this.typeCache || fresh ) {
				let types = [];

				try {
					types = await ds.Api.contentTypes();
				} catch ( error ) {
					types = [];
				}

				this.typeCache = [
					...types.map( ( type ) => ( { value: type.slug, label: type.plural, fields: type.fields || [] } ) ),
					{ value: 'post', label: 'Posts', fields: [] },
					{ value: 'page', label: 'Pages', fields: [] },
				];
			}

			return this.typeCache;
		}

		// A new loop: on archive-x the posts of x (from the address), else the first post type.
		loopType() {
			const types = this.typeCache || [];
			const match = this.page && this.page.slug ? this.page.slug.match( /^archive-(.+)$/ ) : null;
			const archive = match ? types.find( ( type ) => type.value === match[ 1 ] ) : null;
			const pick = archive || types[ 0 ] || { value: 'post', label: 'Posts' };

			return { slug: pick.value, label: pick.label, inherit: Boolean( archive ) };
		}

		// The loop a row is inside (closest), with its post type and that type's fields, or null.
		async loopAround( key ) {
			const parts = key.split( '.' );

			for ( let i = parts.length - 1; i > 0; i-- ) {
				const entry = this.structure.byKey.get( parts.slice( 0, i ).join( '.' ) );

				if ( entry && entry.isLoop ) {
					const query = entry.attrs.query || {};
					const match = this.page && this.page.slug ? this.page.slug.match( /^archive-(.+)$/ ) : null;
					const slug = query.postType || ( query.inherit && match ? match[ 1 ] : 'post' );
					const type = ( await this.postTypes( true ) ).find( ( item ) => item.value === slug );

					return { label: type ? type.label : slug, fields: type ? type.fields : [] };
				}
			}

			return null;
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
			await ds.Api.createPart( name );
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

			await ds.Api.renamePart( from, to );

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
			if ( file === '' || ( this.page && this.page.component === file ) ) {
				window.clearTimeout( this.structure.timer );
				this.structure.setTemplate( await this.textOf( this.page.file ), this.pageTitle() );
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

			// A copy of a component: its values (no HTML of its own here).
			if ( entry.isComponent ) {
				const loop = await this.loopAround( key );

				this.propsTarget = null;
				this.props.show( entry, null, [
					{
						title: this.componentTitle( entry.component ) + ' properties',
						node: ds.ComponentValues.build( this.parts.find( entry.component ), entry.attrs || {}, loop, {
							onChange: ( props, map ) => this.actions.setComponentValues( entry, props, map ),
							chooseImage: () => this.chooseImage(),
						} ),
					},
				] );
				return;
			}

			const target = entry.isPart ? entry.outer : { file: entry.file, line: entry.line };
			const sections = [];
			let info = null;

			if ( target && this.pathFor( target.file ) ) {
				const text = await this.textOf( this.pathFor( target.file ) );
				const node = ds.BlockParser.findLine( ds.BlockParser.parse( text ), target.line );

				info = ds.ElementMarkup.info( text, node );

				// Text that comes from a component property: the HTML only holds a placeholder.
				const bound = node && node.attrs.metadata && node.attrs.metadata.bindings ? node.attrs.metadata.bindings : null;

				if ( info && bound && bound.content && bound.content.source === 'desk/prop' ) {
					info.text = null;
				}

				if ( node && entry.isLoop ) {
					sections.push( {
						title: 'Loop',
						node: ds.LoopSettings.build( node.attrs.query || {}, await this.postTypes( true ), ds.BlockActions.emptyMessage( text, node ), {
							onChange: ( settings ) => this.actions.setLoop( entry, settings ),
						} ),
					} );
				}

				// While editing a component: which property this element shows.
				const component = this.page && this.page.component === target.file ? this.parts.find( target.file ) : null;

				if ( node && component && ds.PropBinding.supports( node.block ) ) {
					sections.push( {
						title: 'Property',
						node: ds.PropBinding.build( node.block, component.props, node.attrs.metadata && node.attrs.metadata.bindings, {
							onChange: ( attribute, prop ) => this.actions.setBinding( entry, attribute, prop ),
							onNew: ( attribute ) => this.newPropFor( entry, info, attribute ),
						} ),
					} );
				}
			}

			this.propsTarget = target ? { target, select: { file: entry.file, line: entry.line } } : null;
			this.props.show( entry, info, sections );
		}

		// "+ New property" on an element of the component being edited: a property named after the
		// element (its Structure name), its current text as the default, then connected.
		async newPropFor( entry, info, attribute ) {
			let value = '';
			let type = 'text';

			if ( info ) {
				if ( attribute === 'url' ) {
					value = info.image ? info.image.src : info.link ? info.link.href : '';
					type = info.image ? 'image' : 'url';
				} else if ( attribute === 'alt' ) {
					value = info.image ? info.image.alt : '';
				} else if ( attribute === 'text' ) {
					value = info.link ? info.link.text : '';
				} else {
					value = ( info.text || '' ).replace( /<[^>]+>/g, '' ).trim();
				}
			}

			const label = ( entry.label || entry.title || 'Text' ) + ( attribute === 'alt' ? ' alt' : attribute === 'url' && type === 'url' ? ' link' : '' );
			const key = await this.componentPanel.addProp( label, value, type );

			if ( key ) {
				await this.actions.setBinding( entry, attribute, key );
			}
		}

		changeElement( changes ) {
			if ( this.propsTarget ) {
				this.actions.updateElement( this.propsTarget.target, this.propsTarget.select, changes );
			}
		}

		// One image for the page (Selected panel, component properties): Studio's own Media
		// (Content > Media) in picking mode. Resolves to { id, url, alt } or null.
		async chooseImage() {
			const chosen = this.contentHub.chooseImage();

			this.views.show( 'content' );

			const image = await chosen;

			if ( this.views.current === 'content' ) {
				this.views.close();
			}

			return image;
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
				await ds.Api.deletePart( name );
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

			// The panel must be visible first: the code editor cannot draw while it is hidden.
			this.showViewEditor( true );

			if ( await this.templateView.show( files ) ) {
				this.templates.setActive( 'part:' + part.name );
				this.templateView.refresh();
			} else {
				this.showViewEditor( false );
			}
		}

		// Artefacts: a file from the tree, or a search hit (line: go to it and select it).
		async openFile( path, line = 0 ) {
			if ( await this.fileView.show( [ { label: path.split( '/' ).pop(), path } ] ) ) {
				this.tree.setActive( path );

				if ( line ) {
					this.fileView.goToLine( line );
				}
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
			this.selected = data;
			ds.Api.saveSelection( data ).catch( () => {} );
		}

		// The selected element as one line for Claude's prompt.
		selectionText() {
			const s = this.selected;

			if ( ! s || ! s.file ) {
				return '';
			}

			let text = '[element ' + ( s.cls ? '.' + s.cls : '(no class)' );

			if ( s.count > 1 ) {
				text += ' (copy ' + ( s.index + 1 ) + ' of ' + s.count + ')';
			}

			text += ' in ' + s.file + ':' + s.line;

			if ( s.styles ) {
				text += ', styles ' + s.styles + ( s.stylesLine ? ':' + s.stylesLine : ' (no rule yet)' );
			}

			return text + ']';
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
			} else if ( /^themes\/desk-theme\/(parts|templates|components)\/[^/]+\.html$/.test( path ) ) {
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

				if ( sig !== this.lastSig ) {
					this.typeCache = null; // schema files may have changed
				}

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
				this.structure.setTemplate( await this.textOf( this.page.file ), this.pageTitle() );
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

			// The Claude terminal; Studio starts its helper (Settings > Claude, or the Start button).
			const terminal = new ds.Terminal(
				root.querySelector( '#ds-terminal' ),
				root.querySelector( '#ds-term-status' ),
				root.querySelector( '#ds-term-connect' )
			);
			// The bar under it: files, screenshots, the selected element and pinned files into the prompt.
			this.chat = new ds.ChatContext( root.querySelector( '#ds-ctx' ), terminal, { selected: () => this.selectionText() } );
			const site = new ds.SiteSettings( root.querySelector( '#ds-site' ) );
			const claude = new ds.ClaudeSettings( root.querySelector( '#ds-claude-settings' ), terminal );
			const deploySettings = new ds.DeploySettings( root.querySelector( '#ds-deploy-settings' ) );
			const panels = { site, claude, deploy: deploySettings };

			// First run on a new site (made with `desk new`): design, GitHub, first push.
			const setup = new ds.SiteSetup( root, { designSaved: () => this.canvas.reload() } );
			setup.openIfNeeded();
			root.querySelector( '.ds-dset__setup' ).addEventListener( 'click', () => {
				modal.hidden = true;
				setup.open();
			} );
			const closeSettings = () => {
				modal.hidden = true;
			};

			// Settings tabs: Site, Deploy, Claude. (Design has its own view on the rail.)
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
				showTab( 'site' );
			} );
			root.querySelector( '#ds-close-settings' ).addEventListener( 'click', closeSettings );

			// The cloud icon: review, send to staging, promote to live.
			this.deployPanel = new ds.DeployPanel( root.querySelector( '#ds-deploy-panel' ), root.querySelector( '#ds-deploy' ), {
				unsaved: () => {
					const open = [];

					if ( ds.EditorPane.hasChanges() ) {
						open.push( 'code panes' );
					}

					if ( this.designView.dirty ) {
						open.push( 'Design view' );
					}

					if ( this.componentPanel.dirty ) {
						open.push( 'component properties' );
					}

					return open.length ? 'Unsaved changes in the ' + open.join( ', ' ) + '. Save them first (Ctrl+S).' : '';
				},
				openSettings: () => {
					modal.hidden = false;
					showTab( 'deploy' );
				},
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
