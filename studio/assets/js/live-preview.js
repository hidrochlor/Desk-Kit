( function ( ds ) {
	'use strict';

	const STYLE = /^themes\/desk-theme\/styles\/(_tokens|components\/_[a-z0-9-]+)\.scss$/;
	const PAGE = /^themes\/desk-theme\/(templates\/[a-z0-9-]+\.html|parts\/[a-z0-9-]+\.html|components\/[a-z0-9-]+\.html|assets\/js\/components\/[a-z0-9-]+\.js)$/;

	// How long to wait after the last key before the canvas catches up (ms).
	const WAIT = { style: 400, page: 500, script: 1000 };

	// One kind of update (styles, or the page). Runs one request at a time. Edits that arrive while
	// one runs are not queued one by one: when it ends, it runs once more with the newest text.
	class Lane {
		constructor( job ) {
			this.job = job;
			this.timer = null;
			this.busy = false;
			this.again = false;
		}

		soon( wait ) {
			window.clearTimeout( this.timer );
			this.timer = window.setTimeout( () => this.run(), wait );
		}

		async run() {
			window.clearTimeout( this.timer );

			if ( this.busy ) {
				this.again = true;
				return;
			}

			this.busy = true;

			try {
				await this.job();
			} catch ( error ) {
				// The next edit tries again.
			} finally {
				this.busy = false;

				if ( this.again ) {
					this.again = false;
					this.run();
				}
			}
		}
	}

	// The canvas shows unsaved work while you type. Nothing is written to the theme: the files
	// change only on Ctrl+S. Styles: the unsaved SCSS is compiled on the server and swapped into the
	// canvas (no reload). Parts, templates and part scripts: their unsaved text is handed to the
	// server, which draws the canvas page with it, and the canvas reloads.
	class LivePreview {
		constructor( { canvas, onStyleError } ) {
			this.canvas = canvas;
			this.onStyleError = onStyleError || ( () => {} );
			this.sent = {}; // what the server holds for the page: { path: text }

			this.styles = new Lane( () => this.pushStyles() );
			this.page = new Lane( () => this.pushPage() );
		}

		// Before the canvas first loads: drafts left over from an earlier session would show old work.
		reset() {
			this.sent = {};
			return ds.Api.saveDrafts( {} ).catch( () => {} );
		}

		// Every edit in any editor.
		edited( path ) {
			if ( STYLE.test( path ) ) {
				this.styles.soon( WAIT.style );
			} else if ( PAGE.test( path ) ) {
				this.page.soon( /\.js$/.test( path ) ? WAIT.script : WAIT.page );
			}
		}

		// A file was saved. The server dropped its draft; the saved file now shows.
		saved( path ) {
			delete this.sent[ path ];

			if ( STYLE.test( path ) && ! Object.keys( this.styleDrafts() ).length ) {
				// The new main.css is loading (Canvas.refreshStyles). Leave live CSS once it is in.
				this.canvas.setLiveCss( null, true );
			}
		}

		styleDrafts() {
			return ds.EditorPane.drafts( ( path ) => STYLE.test( path ) );
		}

		async pushStyles() {
			const files = this.styleDrafts();

			if ( ! Object.keys( files ).length ) {
				this.canvas.setLiveCss( null );
				this.onStyleError( null );
				return;
			}

			const result = await ds.Api.previewCss( files );

			if ( result.error ) {
				this.onStyleError( result.error ); // the canvas keeps the last CSS that worked
			} else {
				this.canvas.setLiveCss( result.css );
				this.onStyleError( null );
			}
		}

		// Unsaved block HTML is sent as it would be saved: class/tag changes copied into the
		// hidden markers, deleted blocks removed (the same tidy Ctrl+S does).
		pageDrafts() {
			const files = ds.EditorPane.drafts( ( path ) => PAGE.test( path ) );

			Object.keys( files ).forEach( ( path ) => {
				if ( /\.html$/.test( path ) ) {
					let text = files[ path ];

					text = ds.BlockSync.apply( text, ds.BlockSync.sync( text ) );
					text = ds.BlockSync.apply( text, ds.BlockSync.tidy( text ) );
					files[ path ] = text;
				}
			} );

			return files;
		}

		async pushPage() {
			const files = this.pageDrafts();

			// The canvas already shows this (an edit that was saved at once, e.g. a Structure action).
			if ( LivePreview.same( files, this.sent ) ) {
				return;
			}

			// A script that already ran cannot be taken back: script changes need a fresh page
			// (loaded behind the shown one). HTML changes are patched into the page in place.
			const changed = [ ...new Set( [ ...Object.keys( files ), ...Object.keys( this.sent ) ] ) ].filter( ( path ) => files[ path ] !== this.sent[ path ] );

			await ds.Api.saveDrafts( files );
			this.sent = files;

			if ( changed.some( ( path ) => /\.js$/.test( path ) ) ) {
				this.canvas.reload();
			} else {
				await this.canvas.update();
			}
		}

		static same( a, b ) {
			const keys = Object.keys( a );

			return keys.length === Object.keys( b ).length && keys.every( ( key ) => b[ key ] === a[ key ] );
		}
	}

	ds.LivePreview = LivePreview;
} )( window.DeskStudio );
