( function ( ds ) {
	'use strict';

	// One editor pane: one file, save, and a check for changes on disk.
	// Used for the three bottom panes and for the editors inside the full-screen views.
	class EditorPane {
		static all = [];

		// The save button in the canvas bar. Ctrl+S does the same: every pane with changes saves.
		static saveAll() {
			EditorPane.all.forEach( ( pane ) => pane.save() );
		}

		// Reloads every pane whose file changed on disk (and has no unsaved changes).
		static async checkAll() {
			const results = await Promise.all( EditorPane.all.map( ( pane ) => pane.checkDisk() ) );
			return results.some( Boolean );
		}

		constructor( options ) {
			EditorPane.all.push( this );

			const root = options.root;

			this.host = root.querySelector( '.ds-slot__body' );
			this.nameEl = root.querySelector( '.ds-slot__name' );
			this.statusEl = root.querySelector( '.ds-slot__status' );
			this.timer = null;
			this.label = root.dataset.label;
			this.settings = options.settings;
			this.onSaved = options.onSaved;
			this.onChange = options.onChange || ( () => {} );

			this.path = null;
			this.mtime = 0;
			this.cm = null;
			this.textarea = null;
			this.dirty = false;

			document.addEventListener( 'keydown', ( event ) => {
				if ( ( event.ctrlKey || event.metaKey ) && event.key.toLowerCase() === 's' ) {
					event.preventDefault();
					this.save();
				}
			} );
		}

		// CodeMirror draws nothing while its panel is hidden. Call this when it is shown again.
		refresh() {
			if ( this.cm ) {
				this.cm.refresh();
			}
		}

		// Puts the cursor on a line (1 is the first) and scrolls it into view.
		goToLine( line ) {
			if ( ! this.cm ) {
				return;
			}

			this.cm.setCursor( { line: Math.max( 0, line - 1 ), ch: 0 } );
			this.cm.scrollIntoView( { line: Math.max( 0, line - 1 ), ch: 0 }, 80 );
			this.cm.focus();
		}

		// Styles pane: jumps to the rule for a class and selects its first line.
		goToRule( cls ) {
			if ( ! this.cm ) {
				return false;
			}

			const line = ds.ScssLocator.find( this.value(), cls );

			if ( ! line ) {
				this.setStatus( 'No rule for .' + cls + ' yet' );
				return false;
			}

			this.setStatus( '' );
			this.goToLine( line );
			this.cm.setSelection( { line: line - 1, ch: 0 }, { line: line - 1, ch: this.cm.getLine( line - 1 ).length } );
			return true;
		}

		// Puts a block on the line after the cursor, indented like that line. A blank line is
		// replaced instead. "$0" in the text marks where the cursor ends up.
		insertBlock( text ) {
			if ( ! this.cm ) {
				const at = this.textarea.selectionEnd;
				const clean = text.replace( '$0', '' );

				this.textarea.setRangeText( '\n' + clean, at, at, 'end' );
				this.textarea.dispatchEvent( new Event( 'input' ) );
				this.textarea.focus();
				return;
			}

			const cm = this.cm;
			const lineNo = cm.getCursor().line;
			const line = cm.getLine( lineNo );
			const indent = line.match( /^\s*/ )[ 0 ];
			const lines = text.split( '\n' ).map( ( l ) => indent + l );
			const blank = line.trim() === '';
			const first = blank ? lineNo : lineNo + 1;

			if ( blank ) {
				cm.replaceRange( lines.join( '\n' ), { line: lineNo, ch: 0 }, { line: lineNo, ch: line.length } );
			} else {
				cm.replaceRange( '\n' + lines.join( '\n' ), { line: lineNo, ch: line.length } );
			}

			// Find the $0 marker, remove it and put the cursor there.
			const markIndex = lines.findIndex( ( l ) => l.includes( '$0' ) );
			const markLine = first + Math.max( 0, markIndex );
			const ch = markIndex < 0 ? 0 : lines[ markIndex ].indexOf( '$0' );

			if ( markIndex >= 0 ) {
				cm.replaceRange( '', { line: markLine, ch }, { line: markLine, ch: ch + 2 } );
			}

			cm.setCursor( { line: markLine, ch } );
			cm.scrollIntoView( { line: markLine, ch }, 80 );
			cm.focus();
		}

		extension( path ) {
			return path.split( '.' ).pop().toLowerCase();
		}

		value() {
			return this.cm ? this.cm.getValue() : this.textarea.value;
		}

		async open( path ) {
			if ( this.dirty && ! window.confirm( 'Discard unsaved changes in ' + this.path + '?' ) ) {
				return false;
			}

			try {
				this.mount( path, await ds.Api.readFile( path ) );
				return true;
			} catch ( error ) {
				this.setStatus( error.message || 'Could not open the file.', true );
				return false;
			}
		}

		// Empties the pane, for a component that has no file of this kind.
		clear( message ) {
			const note = document.createElement( 'div' );

			note.className = 'ds-slot__empty';
			note.textContent = message || '';
			this.host.replaceChildren( note );
			this.cm = null;
			this.textarea = null;
			this.path = null;
			this.nameEl.textContent = '';
			this.nameEl.title = '';
			this.setDirty( false );
			this.setStatus( '' );
		}

		mount( path, file ) {
			this.host.replaceChildren();

			const textarea = document.createElement( 'textarea' );
			textarea.value = file.content;
			this.host.append( textarea );

			const settings = this.settings[ this.extension( path ) ];

			if ( settings ) {
				this.cm = wp.codeEditor.initialize( textarea, settings ).codemirror;
				this.cm.on( 'change', () => {
					this.setDirty( true );
					this.onChange( this.value() );
				} );
			} else {
				this.cm = null;
				textarea.addEventListener( 'input', () => {
					this.setDirty( true );
					this.onChange( this.value() );
				} );
			}

			this.textarea = textarea;
			this.path = path;
			this.mtime = file.mtime;
			this.nameEl.textContent = path.split( '/' ).pop();
			this.nameEl.title = path;
			this.setDirty( false );
			this.setStatus( '' );
		}

		async save() {
			if ( ! this.path || ! this.dirty ) {
				return;
			}

			this.setStatus( 'Saving...' );

			try {
				const result = await ds.Api.writeFile( this.path, this.value(), this.mtime );
				this.mtime = result.mtime;
				this.setDirty( false );
				this.reportCompile( result.compile, 'Saved' );
				window.setTimeout( () => {
					if ( this.statusEl.textContent === 'Saved' ) {
						this.setStatus( '' );
					}
				}, 1500 );
				this.onSaved( this.path, result.compile );
			} catch ( error ) {
				this.setStatus( error.message || 'Save failed.', true );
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

		// Claude may change files on disk. When the window gets focus, look for that.
		async checkDisk() {
			if ( ! this.path ) {
				return false;
			}

			try {
				const file = await ds.Api.readFile( this.path );

				if ( file.mtime === this.mtime ) {
					return false;
				}

				if ( this.dirty ) {
					this.setStatus( 'File changed on disk. Saving will be refused until you reload.', true );
					return false;
				}

				this.mount( this.path, file );
				this.setStatus( 'Reloaded from disk' );
				return true;
			} catch ( error ) {
				return false;
			}
		}

		setDirty( dirty ) {
			this.dirty = dirty;
			this.nameEl.classList.toggle( 'is-dirty', dirty );
		}

		setStatus( message, isError = false ) {
			this.statusEl.textContent = message;
			this.statusEl.title = message;
			this.statusEl.classList.toggle( 'is-error', isError );
		}
	}

	ds.EditorPane = EditorPane;
} )( window.DeskStudio );
