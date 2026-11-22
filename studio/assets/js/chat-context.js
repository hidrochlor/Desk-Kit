( function ( ds ) {
	'use strict';

	// The bar under the Claude terminal: puts context into Claude's prompt without sending it.
	// - + File, or paste (Ctrl+V a screenshot) / drop on the terminal: the helper saves the file in a
	//   temp folder and pastes its path; Claude Code attaches images by path.
	// - + Selected: the element last clicked on the canvas or in Structure (class, file:line, SCSS line).
	// - Pins: files Claude should read often (design system notes...), paths from wp-content, kept
	//   in this browser. A click pastes @path; right-click removes the pin.
	class ChatContext {
		static KEY = 'desk-studio-chat-pins';

		constructor( bar, terminal, { selected } ) {
			this.bar = bar;
			this.terminal = terminal;
			this.selected = selected; // () => text | ''
			this.pinsEl = bar.querySelector( '.ds-ctx__pins' );
			this.input = bar.querySelector( '.ds-ctx__input' );

			bar.addEventListener( 'click', ( event ) => {
				const button = event.target.closest( '[data-ctx]' );

				if ( button ) {
					this.act( button.dataset.ctx, button );
				}
			} );
			bar.addEventListener( 'contextmenu', ( event ) => {
				const pin = event.target.closest( '[data-pin]' );

				if ( pin ) {
					event.preventDefault();
					this.savePins( this.pins().filter( ( p ) => p !== pin.dataset.pin ) );
				}
			} );
			this.input.addEventListener( 'change', () => {
				this.attachAll( this.input.files );
				this.input.value = '';
			} );

			// Paste and drop on the terminal. Capture phase: xterm would otherwise take the paste as text.
			const box = terminal.container;

			box.addEventListener( 'paste', ( event ) => {
				const files = [ ...( event.clipboardData ? event.clipboardData.files : [] ) ];

				if ( files.length ) {
					event.preventDefault();
					event.stopImmediatePropagation();
					this.attachAll( files );
				}
			}, true );
			box.addEventListener( 'dragover', ( event ) => {
				if ( event.dataTransfer && [ ...event.dataTransfer.types ].includes( 'Files' ) ) {
					event.preventDefault();
					box.classList.add( 'is-drop' );
				}
			} );
			box.addEventListener( 'dragleave', () => box.classList.remove( 'is-drop' ) );
			box.addEventListener( 'drop', ( event ) => {
				box.classList.remove( 'is-drop' );

				if ( event.dataTransfer && event.dataTransfer.files.length ) {
					event.preventDefault();
					this.attachAll( event.dataTransfer.files );
				}
			} );

			this.renderPins();
		}

		act( what, button ) {
			if ( what === 'file' ) {
				this.input.click();
			} else if ( what === 'selected' ) {
				const text = this.selected();

				if ( ! this.ready() ) {
					return;
				}

				if ( text ) {
					this.terminal.paste( text + ' ' );
				} else {
					this.terminal.setStatus( 'Select an element on the canvas or in Structure first.', true );
				}
			} else if ( what === 'pin' ) {
				this.askPin( button );
			} else if ( what === 'use-pin' && this.ready() ) {
				this.terminal.paste( '@' + button.dataset.pin + ' ' );
			}
		}

		ready() {
			if ( this.terminal.connected ) {
				return true;
			}

			this.terminal.setStatus( 'Claude is not connected. Press Start or Connect.', true );
			return false;
		}

		async attachAll( files ) {
			if ( ! this.ready() ) {
				return;
			}

			for ( const file of files ) {
				await this.terminal.attach( file );
			}
		}

		// A small inline field instead of a native prompt.
		askPin( button ) {
			if ( this.bar.querySelector( '.ds-ctx__field' ) ) {
				return;
			}

			const field = document.createElement( 'input' );

			field.type = 'text';
			field.className = 'ds-ctx__field';
			field.placeholder = 'themes/desk-theme/styles/_tokens.scss';
			button.before( field );
			field.focus();

			const done = ( keep ) => {
				const value = field.value.trim().replace( /\\/g, '/' ).replace( /^\/+/, '' );

				field.remove();

				if ( keep && value && ! this.pins().includes( value ) ) {
					this.savePins( [ ...this.pins(), value ] );
				}
			};

			field.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					done( true );
				} else if ( event.key === 'Escape' ) {
					done( false );
				}
			} );
			field.addEventListener( 'blur', () => done( true ) );
		}

		pins() {
			try {
				const list = JSON.parse( localStorage.getItem( ChatContext.KEY ) || '[]' );
				return Array.isArray( list ) ? list.filter( ( p ) => typeof p === 'string' ) : [];
			} catch ( error ) {
				return [];
			}
		}

		savePins( list ) {
			try {
				localStorage.setItem( ChatContext.KEY, JSON.stringify( list ) );
			} catch ( error ) {
				// Storage off: pins last until reload.
			}

			this.renderPins( list );
		}

		renderPins( list = this.pins() ) {
			this.pinsEl.replaceChildren(
				...list.map( ( path ) => {
					const el = document.createElement( 'button' );

					el.type = 'button';
					el.className = 'ds-ctx__btn ds-ctx__pin';
					el.dataset.ctx = 'use-pin';
					el.dataset.pin = path;
					el.textContent = '@' + path.split( '/' ).pop();
					el.title = '@' + path + ' (right-click to unpin)';
					return el;
				} )
			);
		}
	}

	ds.ChatContext = ChatContext;
} )( window.DeskStudio );
