( function ( ds ) {
	'use strict';

	// One editor pane: shows one file at a time, but keeps every file it opened in its own buffer
	// (text, undo history, unsaved state). Switching files never asks to discard: unsaved changes
	// wait in their buffer until Ctrl+S or the save icon, which save every changed file.
	// Used for the three bottom panes and for the editors inside the full-screen views.
	class EditorPane {
		static all = [];

		// Called with true/false when any pane gains or loses unsaved changes (the save icon).
		static onChanges = () => {};

		// The save button in the canvas bar. Ctrl+S does the same: every changed file saves, then one
		// notice says what happened (Victor: a save should be seen).
		static async saveAll() {
			const results = await Promise.all( EditorPane.all.map( ( pane ) => pane.save() ) );
			const saved = results.flatMap( ( result ) => result.saved );
			const failed = results.flatMap( ( result ) => result.failed );
			const scss = results.map( ( result ) => result.scssError ).find( Boolean );
			const name = ( path ) => path.split( '/' ).pop();
			const list = ( paths ) => paths.slice( 0, 3 ).map( name ).join( ', ' ) + ( paths.length > 3 ? ' +' + ( paths.length - 3 ) : '' );

			// Victor: just "Saved" with the tick; the names show on hover.
			if ( failed.length ) {
				ds.Toast.show( 'Not saved: ' + failed.map( ( item ) => name( item.path ) + ' (' + item.message + ')' ).join( '; ' ), 'bad' );
			} else if ( scss ) {
				ds.Toast.show( 'Saved, but the SCSS has an error: ' + scss, 'warn' );
			} else {
				ds.Toast.show( 'Saved', 'ok', 1800, saved.length ? list( saved ) : 'Nothing had changed' );
			}

			return results;
		}

		// Called with a file's path on every edit, and when a buffer is dropped (live preview).
		static onEdit = () => {};

		// { path: text } of every buffer with unsaved changes whose path passes test().
		static drafts( test ) {
			const out = {};

			EditorPane.all.forEach( ( pane ) => {
				pane.buffers.forEach( ( buffer, path ) => {
					if ( buffer.dirty && test( path ) ) {
						out[ path ] = pane.valueOf( path );
					}
				} );
			} );

			return out;
		}

		static hasChanges() {
			return EditorPane.all.some( ( pane ) => [ ...pane.buffers.values() ].some( ( buffer ) => buffer.dirty ) );
		}

		// Reloads every buffer whose file changed on disk (and has no unsaved changes).
		// One request asks for all modified times; only changed files are read.
		static async checkAll() {
			const paths = [ ...new Set( EditorPane.all.flatMap( ( pane ) => [ ...pane.buffers.keys() ] ) ) ];

			if ( ! paths.length ) {
				return false;
			}

			let times;

			try {
				times = await ds.Api.mtimes( paths );
			} catch ( error ) {
				return false;
			}

			let changed = false;

			for ( const pane of EditorPane.all ) {
				for ( const [ path, buffer ] of pane.buffers ) {
					if ( times[ path ] && times[ path ] !== buffer.mtime && ( await pane.checkFile( path ) ) ) {
						changed = true;
					}
				}
			}

			return changed;
		}

		// A file was renamed or deleted: drop its buffers everywhere.
		static forgetAll( path ) {
			EditorPane.all.forEach( ( pane ) => pane.forget( path ) );
		}

		constructor( options ) {
			EditorPane.all.push( this );

			const root = options.root;

			this.host = root.querySelector( '.ds-slot__body' );
			this.nameEl = root.querySelector( '.ds-slot__name' );
			this.statusEl = root.querySelector( '.ds-slot__status' );
			this.label = root.dataset.label;
			this.settings = options.settings;
			this.onSaved = options.onSaved;
			this.onChange = options.onChange || ( () => {} );
			this.hints = options.hints || null; // ScssHints for SCSS files
			this.lockMessage = '';

			this.buffers = new Map(); // path -> { doc, text, mtime, dirty }
			this.path = null;
			this.ext = '';
			this.cm = null;
			this.textarea = null;
			this.markers = null;
			this.loading = false;

			// One Ctrl+S for all panes (bound once), so one notice covers the whole save. Caught on the
			// window in the capture phase: it runs before any panel, editor or field sees the key, so
			// nothing can swallow it (it only worked from the canvas, which forwards the key).
			if ( ! EditorPane.keyBound ) {
				EditorPane.keyBound = true;
				window.addEventListener(
					'keydown',
					( event ) => {
						if ( ( event.ctrlKey || event.metaKey ) && ! event.altKey && ( event.code === 'KeyS' || event.key.toLowerCase() === 's' ) ) {
							event.preventDefault();

							if ( ! event.repeat ) {
								EditorPane.saveAll();
							}
						}
					},
					true
				);
			}
		}

		get dirty() {
			const buffer = this.buffers.get( this.path );
			return Boolean( buffer && buffer.dirty );
		}

		// CodeMirror draws nothing while its panel is hidden. Call this when it is shown again.
		refresh() {
			if ( this.cm ) {
				this.cm.refresh();
			}
		}

		// Puts the cursor on a line (1 is the first) and scrolls it into view.
		// focus: false leaves the keyboard where it is (e.g. in the Structure panel).
		goToLine( line, focus = true ) {
			if ( ! this.cm ) {
				return;
			}

			this.cm.setCursor( { line: Math.max( 0, line - 1 ), ch: 0 } );
			this.cm.scrollIntoView( { line: Math.max( 0, line - 1 ), ch: 0 }, 80 );

			if ( focus ) {
				this.cm.focus();
			}
		}

		// Styles pane: jumps to the rule for a class and selects its first line.
		goToRule( cls, focus = true ) {
			if ( ! this.cm ) {
				return false;
			}

			const line = ds.ScssLocator.find( this.value(), cls );

			if ( ! line ) {
				this.setStatus( 'No rule for .' + cls + ' yet' );
				return false;
			}

			this.setStatus( '' );
			this.goToLine( line, focus );
			this.cm.setSelection( { line: line - 1, ch: 0 }, { line: line - 1, ch: this.cm.getLine( line - 1 ).length } );
			return true;
		}

		extension( path ) {
			return path.split( '.' ).pop().toLowerCase();
		}

		isHtml( path = this.path ) {
			return Boolean( path ) && this.extension( path ) === 'html';
		}

		value() {
			return this.path ? this.valueOf( this.path ) : '';
		}

		valueOf( path ) {
			const buffer = this.buffers.get( path );

			if ( ! buffer ) {
				return '';
			}

			return buffer.doc ? buffer.doc.getValue() : buffer.text;
		}

		// Replaces the text of the shown file in one step (one Ctrl+Z), changing only what differs.
		// Studio's own edits: the block-marker guard lets them through.
		replaceText( after ) {
			const before = this.value();

			if ( before === after ) {
				return;
			}

			if ( ! this.cm ) {
				this.textarea.value = after;
				this.textarea.dispatchEvent( new Event( 'input' ) );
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

			const cm = this.cm;
			cm.replaceRange( after.slice( head, after.length - tail ), cm.posFromIndex( head ), cm.posFromIndex( before.length - tail ), ds.BlockMarkers.ORIGIN );
		}

		// Shows a file. Already open in this pane: its buffer, unsaved changes included.
		async open( path ) {
			try {
				if ( ! this.buffers.has( path ) ) {
					const file = await ds.Api.readFile( path );
					this.buffers.set( path, { doc: null, text: file.content, mtime: file.mtime, dirty: false } );
				}

				this.show( path );
				return true;
			} catch ( error ) {
				this.setStatus( error.message || 'Could not open the file.', true );
				return false;
			}
		}

		show( path ) {
			const buffer = this.buffers.get( path );
			const ext = this.extension( path );

			if ( this.cm && this.ext === ext && buffer.doc ) {
				if ( this.cm.getDoc() !== buffer.doc ) {
					this.cm.swapDoc( buffer.doc );
				}
			} else if ( this.cm && this.ext === ext && this.settings[ ext ] ) {
				buffer.doc = new wp.CodeMirror.Doc( buffer.text, this.cm.getOption( 'mode' ) );
				this.cm.swapDoc( buffer.doc );
			} else {
				this.mount( path, buffer );
			}

			this.path = path;
			this.ext = ext;

			if ( this.markers ) {
				this.markers.hide();
			}

			this.nameEl.textContent = path.split( '/' ).pop();
			this.nameEl.title = path;
			this.showDirty();
			this.setStatus( '' );
			this.refresh();
			this.applyLock();
		}

		// Read-only, with a message over the code (e.g. Styles before the section has a class).
		lock( message ) {
			this.lockMessage = message;
			this.applyLock();
		}

		unlock() {
			this.lockMessage = '';
			this.applyLock();
		}

		applyLock() {
			const locked = Boolean( this.lockMessage && this.path );
			let note = this.host.querySelector( '.ds-slot__lock' );

			if ( this.cm ) {
				this.cm.setOption( 'readOnly', locked ? 'nocursor' : false );
			}

			if ( ! locked ) {
				if ( note ) {
					note.remove();
				}

				return;
			}

			if ( ! note ) {
				note = document.createElement( 'div' );
				note.className = 'ds-slot__lock';
				this.host.append( note );
			}

			note.textContent = this.lockMessage;
		}

		// A new editor for this kind of file.
		mount( path, buffer ) {
			this.detach();

			const textarea = document.createElement( 'textarea' );
			textarea.value = buffer.doc ? buffer.doc.getValue() : buffer.text;
			this.host.replaceChildren( textarea );
			this.textarea = textarea;
			this.markers = null;

			const settings = this.settings[ this.extension( path ) ];

			if ( ! settings ) {
				this.cm = null;
				textarea.addEventListener( 'input', () => {
					this.buffers.get( this.path ).text = textarea.value;
					this.changed();
				} );
				return;
			}

			this.cm = wp.codeEditor.initialize( textarea, settings ).codemirror;

			if ( buffer.doc ) {
				this.cm.swapDoc( buffer.doc );
			} else {
				buffer.doc = this.cm.getDoc();
			}

			this.cm.on( 'change', () => {
				if ( ! this.loading ) {
					this.changed();
				}
			} );

			// Block HTML: hide WordPress's block markers, Studio looks after them.
			if ( this.extension( path ) === 'html' ) {
				this.markers = new ds.BlockMarkers( this.cm, ( message ) => this.setStatus( message, true ) );
			}

			// SCSS: suggestions for BEM elements, classes, tokens and CSS.
			if ( this.extension( path ) === 'scss' && this.hints ) {
				this.hints.attach( this.cm, ( message ) => this.setStatus( message ) );
			}
		}

		// Frees the shown buffer from the editor, so it can be shown again later.
		detach() {
			if ( this.cm ) {
				this.cm.swapDoc( new wp.CodeMirror.Doc( '' ) );
			}

			this.cm = null;
			this.ext = '';
		}

		changed() {
			this.setDirty( true );
			this.onChange( this.value() );
			EditorPane.onEdit( this.path );
		}

		// Empties the pane, for a part that has no file of this kind. Buffers are kept.
		clear( message ) {
			const note = document.createElement( 'div' );

			this.detach();
			note.className = 'ds-slot__empty';
			note.textContent = message || '';
			this.host.replaceChildren( note );
			this.textarea = null;
			this.markers = null;
			this.path = null;
			this.nameEl.textContent = '';
			this.nameEl.title = '';
			this.showDirty();
			this.setStatus( '' );
		}

		forget( path ) {
			if ( ! this.buffers.has( path ) ) {
				return;
			}

			if ( this.path === path ) {
				this.clear( '' );
			}

			this.buffers.delete( path );
			EditorPane.onChanges( EditorPane.hasChanges() );
			EditorPane.onEdit( path );
		}

		// Before saving block HTML: copy class/tag changes into the hidden markers and drop blocks
		// whose HTML was deleted. Done in the buffer, so Ctrl+Z still works.
		tidyBlocks( path ) {
			const buffer = this.buffers.get( path );

			if ( ! buffer || ! buffer.doc || ! this.isHtml( path ) ) {
				return;
			}

			const run = ( edits ) => {
				const doc = buffer.doc;

				[ ...edits ].sort( ( x, y ) => y.from - x.from ).forEach( ( change ) => {
					doc.replaceRange( change.text, doc.posFromIndex( change.from ), doc.posFromIndex( change.to ), ds.BlockMarkers.ORIGIN );
				} );
			};

			run( ds.BlockSync.sync( buffer.doc.getValue() ) );
			run( ds.BlockSync.tidy( buffer.doc.getValue() ) );
		}

		// Saves every changed file in this pane.
		// Saves this pane's changed files. { saved: [paths], failed: [ { path, message } ], scssError }
		async save() {
			const paths = [ ...this.buffers.keys() ].filter( ( path ) => this.buffers.get( path ).dirty );
			const result = { saved: [], failed: [], scssError: '' };

			for ( const path of paths ) {
				const outcome = await this.saveFile( path );

				if ( outcome === true ) {
					result.saved.push( path );

					if ( this.lastCompileError ) {
						result.scssError = this.lastCompileError;
					}
				} else {
					result.failed.push( { path, message: this.lastSaveError || 'save failed' } );
				}
			}

			return result;
		}

		// Saves one file (when it has changes). Returns false if saving failed.
		async saveFile( path = this.path ) {
			const buffer = this.buffers.get( path );

			if ( ! buffer || ! buffer.dirty ) {
				return true;
			}

			this.tidyBlocks( path );
			this.setStatus( 'Saving...' );

			try {
				const result = await ds.Api.writeFile( path, this.valueOf( path ), buffer.mtime );

				buffer.mtime = result.mtime;
				buffer.dirty = false;
				this.lastCompileError = result.compile && result.compile.error ? result.compile.error : '';
				this.showDirty();
				this.reportCompile( result.compile, 'Saved' );
				window.setTimeout( () => {
					if ( this.statusEl.textContent === 'Saved' ) {
						this.setStatus( '' );
					}
				}, 1500 );
				this.onSaved( path, result.compile );
				return true;
			} catch ( error ) {
				this.lastSaveError = error.message || 'Save failed.';
				this.setStatus( this.lastSaveError, true );
				return false;
			}
		}

		// Shows the result of a SCSS build next to the save status.
		reportCompile( compile, okMessage ) {
			if ( compile && compile.error ) {
				this.setStatus( 'SCSS error: ' + compile.error, true );
			} else {
				this.setStatus( okMessage || '' );
			}
		}


		async checkFile( path ) {
			const buffer = this.buffers.get( path );

			try {
				const file = await ds.Api.readFile( path );

				if ( file.mtime === buffer.mtime ) {
					return false;
				}

				if ( buffer.dirty ) {
					if ( path === this.path ) {
						this.setStatus( 'File changed on disk. Saving will be refused until you reload.', true );
					}

					return false;
				}

				buffer.mtime = file.mtime;

				if ( buffer.doc ) {
					this.loading = buffer.doc === ( this.cm && this.cm.getDoc() );
					buffer.doc.setValue( file.content );
					this.loading = false;
				} else {
					buffer.text = file.content;

					if ( path === this.path && this.textarea ) {
						this.textarea.value = file.content;
					}
				}

				if ( path === this.path ) {
					this.setStatus( 'Reloaded from disk' );
				}

				return true;
			} catch ( error ) {
				return false;
			}
		}

		setDirty( dirty ) {
			const buffer = this.buffers.get( this.path );

			if ( buffer ) {
				buffer.dirty = dirty;
			}

			this.showDirty();
		}

		showDirty() {
			this.nameEl.classList.toggle( 'is-dirty', this.dirty );
			EditorPane.onChanges( EditorPane.hasChanges() );
		}

		setStatus( message, isError = false ) {
			this.statusEl.textContent = message;
			this.statusEl.title = message;
			this.statusEl.classList.toggle( 'is-error', isError );
		}
	}

	ds.EditorPane = EditorPane;
} )( window.DeskStudio );
