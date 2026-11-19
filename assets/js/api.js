( function ( ds ) {
	'use strict';

	const NS = '/desk-studio/v1';

	// All calls to the Studio API live here.
	ds.Api = {
		tree: () => wp.apiFetch( { path: NS + '/tree' } ),

		readFile: ( path ) =>
			wp.apiFetch( { path: NS + '/file?path=' + encodeURIComponent( path ) } ),

		writeFile: ( path, content, mtime ) =>
			wp.apiFetch( {
				path: NS + '/file',
				method: 'PUT',
				data: { path, content, mtime },
			} ),

		components: () => wp.apiFetch( { path: NS + '/components' } ),

		createComponent: ( name ) =>
			wp.apiFetch( { path: NS + '/components', method: 'POST', data: { name } } ),

		renameComponent: ( from, to ) =>
			wp.apiFetch( { path: NS + '/components/rename', method: 'POST', data: { from, to } } ),

		templates: () => wp.apiFetch( { path: NS + '/templates' } ),

		createTemplate: ( slug ) =>
			wp.apiFetch( { path: NS + '/templates', method: 'POST', data: { slug } } ),

		// Compiles SCSS only if a file changed on disk since the last build.
		compile: () => wp.apiFetch( { path: NS + '/compile', method: 'POST' } ),

		design: () => wp.apiFetch( { path: NS + '/design' } ),

		saveDesign: ( data ) => wp.apiFetch( { path: NS + '/design', method: 'POST', data } ),

		state: () => wp.apiFetch( { path: NS + '/state' } ),

		// What is selected, for Claude.
		saveSelection: ( data ) => wp.apiFetch( { path: NS + '/selection', method: 'POST', data } ),

		helper: () => wp.apiFetch( { path: NS + '/helper' } ),
	};
} )( ( window.DeskStudio = window.DeskStudio || {} ) );
