( function ( ds ) {
	'use strict';

	const NS = '/desk-studio/v1';

	// Local's PHP on Windows has only a few workers and falls over when Studio fires a burst of
	// requests at once (nginx then shows "502 Bad Gateway"). Every Studio call waits in this
	// queue, at most two at a time.
	const MAX_AT_ONCE = 2;
	const waiting = [];
	let running = 0;

	function next() {
		if ( running >= MAX_AT_ONCE || ! waiting.length ) {
			return;
		}

		const job = waiting.shift();

		running++;
		wp.apiFetch( job.options )
			.then( job.resolve, job.reject )
			.finally( () => {
				running--;
				next();
			} );
	}

	function call( options ) {
		return new Promise( ( resolve, reject ) => {
			waiting.push( { options, resolve, reject } );
			next();
		} );
	}

	// All calls to the Studio API live here.
	ds.Api = {
		tree: () => call( { path: NS + '/tree' } ),

		// Artefacts search: { files: [ {path, count, hits: [{line, text}]} ], more }.
		searchFiles: ( q ) => call( { path: NS + '/files/search?q=' + encodeURIComponent( q ) } ),

		readFile: ( path ) => call( { path: NS + '/file?path=' + encodeURIComponent( path ) } ),

		writeFile: ( path, content, mtime ) =>
			call( {
				path: NS + '/file',
				method: 'PUT',
				data: { path, content, mtime },
			} ),

		// { path: mtime } for many files at once (0 = missing).
		mtimes: ( paths ) => call( { path: NS + '/mtimes', method: 'POST', data: { paths } } ),

		// Parts: the sections (parts/x.html), with their files and whether a page uses them.
		parts: () => call( { path: NS + '/parts' } ),

		createPart: ( name ) => call( { path: NS + '/parts', method: 'POST', data: { name } } ),

		// Deletes an unused part's three files (refused while a page uses it).
		deletePart: ( name ) => call( { path: NS + '/parts/delete', method: 'POST', data: { name } } ),

		renamePart: ( from, to ) => call( { path: NS + '/parts/rename', method: 'POST', data: { from, to } } ),

		// Content hub > Media: { images, quality, canConvert, heavy }.
		media: () => call( { path: NS + '/media' } ),

		// Converts images to WebP (again: make WebP ones once more from their original).
		mediaConvert: ( ids, again ) => call( { path: NS + '/media/convert', method: 'POST', data: { ids, again } } ),

		// Renames an image (all its files) and every place that uses it; skip = theme files with
		// unsaved changes (refused if one of them uses it). { image, files, posts }
		mediaRename: ( id, name, skip ) => call( { path: NS + '/media/rename', method: 'POST', data: { id, name, skip } } ),

		// Moves a batch of older uploads into uploads/desk/ (and every place that uses them).
		// { moved, left, files, posts, failed: [ { id, reason } ] }
		mediaMove: ( skip ) => call( { path: NS + '/media/move', method: 'POST', data: { skip } } ),

		mediaAlt:( id, alt ) => call( { path: NS + '/media/alt', method: 'POST', data: { id, alt } } ),

		// Deletes the unused ones among these: { deleted: [ids], kept: [ { id, reason } ] }.
		mediaDelete: ( ids ) => call( { path: NS + '/media/delete', method: 'POST', data: { ids } } ),

		mediaQuality: ( quality ) => call( { path: NS + '/media/quality', method: 'POST', data: { quality } } ),

		// The component library: [ { name, kind, title, props, files, used } ].
		library: () => call( { path: NS + '/library' } ),

		createLibraryItem: ( title ) => call( { path: NS + '/library', method: 'POST', data: { title } } ),

		// props: [ { key, label, type, default } ]
		saveLibraryItem: ( name, title, props ) => call( { path: NS + '/library/save', method: 'POST', data: { name, title, props } } ),

		deleteLibraryItem: ( name ) => call( { path: NS + '/library/delete', method: 'POST', data: { name } } ),

		templates: () => call( { path: NS + '/templates' } ),

		// The Templates canvas: [ { key, title, archive, cards: [ { slug, label, title, file, preview, exists } ] } ].
		templateBoard: () => call( { path: NS + '/templates/board' } ),

		// Menu editor: { file, menus: [ { index, name, links: [ { label, url, newTab } ], other } ], suggestions }.
		menus: ( part ) => call( { path: NS + '/menus?part=' + encodeURIComponent( part ) } ),

		saveMenu: ( part, index, links ) => call( { path: NS + '/menus', method: 'POST', data: { part, index, links } } ),

		// Content hub: post types and fields.
		contentTypes: () => call( { path: NS + '/content-types' } ),

		saveContentType: ( type ) => call( { path: NS + '/content-types', method: 'POST', data: type } ),

		deleteContentType: ( slug, templates ) => call( { path: NS + '/content-types/delete', method: 'POST', data: { slug, templates } } ),

		saveFields: ( slug, fields ) => call( { path: NS + '/content-types/fields', method: 'POST', data: { slug, fields } } ),

		contentItem: ( id ) => call( { path: NS + '/content-types/item?id=' + Number( id ) } ),

		// item: { id? (none = new), type, title, status, meta: { key: value } }
		saveContentItem: ( item ) => call( { path: NS + '/content-types/item-save', method: 'POST', data: item } ),

		duplicateContentItem: ( id ) => call( { path: NS + '/content-types/item-duplicate', method: 'POST', data: { id } } ),

		deleteContentItem: ( id ) => call( { path: NS + '/content-types/item-delete', method: 'POST', data: { id } } ),

		contentItems: ( slug ) => call( { path: NS + '/content-types/items?slug=' + encodeURIComponent( slug ) } ),

		deleteTemplate: ( slug ) => call( { path: NS + '/templates/delete', method: 'POST', data: { slug } } ),

		renameTemplate: ( from, to ) => call( { path: NS + '/templates/rename', method: 'POST', data: { from, to } } ),

		// One of the real pages (about, contact, privacy-policy, terms-and-conditions): template + page.
		createPage: ( key ) => call( { path: NS + '/templates/page', method: 'POST', data: { key } } ),

		createTemplate: ( slug ) => call( { path: NS + '/templates', method: 'POST', data: { slug } } ),

		// Compiles SCSS only if a file changed on disk since the last build.
		compile: () => call( { path: NS + '/compile', method: 'POST' } ),

		// tidy: also delete font files no saved font uses (only when nothing is unsaved).
		design: ( tidy = false ) => call( { path: NS + '/design' + ( tidy ? '?tidy=1' : '' ) } ),

		saveDesign: ( data ) => call( { path: NS + '/design', method: 'POST', data } ),
		// The generated _tokens.scss block for unsaved values (Design > Output).
		previewDesign: ( data ) => call( { path: NS + '/design/preview', method: 'POST', data } ),
		replaceSize: ( value, slug, skip ) => call( { path: NS + '/design/replace-size', method: 'POST', data: { value, slug, skip } } ),
		fontCatalogue: () => call( { path: NS + '/design/fonts' } ),
		fontFile: ( id, weight, style ) => call( { path: NS + '/design/fonts/get', method: 'POST', data: { id, weight, style } } ),

		state: () => call( { path: NS + '/state' } ),

		// Live preview: unsaved parts, templates and part scripts for the canvas page ({} clears).
		saveDrafts: ( files ) => call( { path: NS + '/preview/drafts', method: 'POST', data: { files } } ),

		// Live preview: { css, error } as if the unsaved SCSS files were saved. Writes nothing.
		previewCss: ( files ) => call( { path: NS + '/preview/css', method: 'POST', data: { files } } ),

		// The Claude helper: status, and start / stop / autostart from Studio.
		helper: () => call( { path: NS + '/helper' } ),

		helperAction: ( action, data = {} ) => call( { path: NS + '/helper/' + action, method: 'POST', data } ),

		// Settings > Site (plugins/desk-runtime/settings.json).
		siteSettings: () => call( { path: NS + '/site-settings' } ),

		saveSiteSettings: ( data ) => call( { path: NS + '/site-settings', method: 'POST', data } ),

		// Deploy (cloud icon) and Settings > Deploy. Settings are this laptop's, not in the repo.
		deploySettings: () => call( { path: NS + '/deploy' } ),
		saveDeploySettings: ( data ) => call( { path: NS + '/deploy/settings', method: 'POST', data } ),
		deployGithub: () => call( { path: NS + '/deploy/github', method: 'POST' } ),
		// Points this site folder at another GitHub repository (owner/name); sets Git up if needed.
		deployRepo: ( repo ) => call( { path: NS + '/deploy/repo', method: 'POST', data: { repo } } ),
		// The site's desk-runtime against the kit's: { site, kit, state, changed, message }
		runtime: () => call( { path: NS + '/runtime' } ),
		updateRuntime: () => call( { path: NS + '/runtime/update', method: 'POST' } ),
		// "Set up this site" (new sites from `desk new`): { design, git, pushed, done, show, repo, name }
		setup: () => call( { path: NS + '/setup' } ),
		setupDesign: () => call( { path: NS + '/setup/design', method: 'POST' } ),
		setupGithub: ( name ) => call( { path: NS + '/setup/github', method: 'POST', data: { name } } ),
		setupPush: () => call( { path: NS + '/setup/push', method: 'POST' } ),
		setupDismiss: ( on ) => call( { path: NS + '/setup/dismiss', method: 'POST', data: { on } } ),
		deploySite: ( url ) => call( { path: NS + '/deploy/site', method: 'POST', data: { url } } ),
		// { checks, files, deleted, warn, unpushed, empty, ready, message, pipeline }
		deployReview: () => call( { path: NS + '/deploy/review', method: 'POST' } ),
		deployPipeline: () => call( { path: NS + '/deploy/pipeline' } ),
		// target: staging | live -> { reached, id, expected, match, error }
		deployCheck: ( target ) => call( { path: NS + '/deploy/check', method: 'POST', data: { target } } ),
		deploySend: ( message, removeDeleted ) => call( { path: NS + '/deploy/send', method: 'POST', data: { message, removeDeleted } } ),
		deployPromote: ( confirm ) => call( { path: NS + '/deploy/promote', method: 'POST', data: { confirm } } ),
		deployBack: ( sha ) => call( { path: NS + '/deploy/back', method: 'POST', data: { sha } } ),


		// What is selected, for Claude.
		saveSelection: ( data ) => call( { path: NS + '/selection', method: 'POST', data } ),
	};
} )( ( window.DeskStudio = window.DeskStudio || {} ) );
