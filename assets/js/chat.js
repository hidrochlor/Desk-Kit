( function ( ds ) {
	'use strict';

	const SESSION_KEY = 'deskStudioSession';

	function el( tag, className, text ) {
		const node = document.createElement( tag );

		if ( className ) {
			node.className = className;
		}

		if ( text !== undefined ) {
			node.textContent = text;
		}

		return node;
	}

	// Safe, small markdown: code blocks, inline code, bold. Everything else is plain text.
	function renderMarkdown( target, text ) {
		target.replaceChildren();

		text.split( /```/ ).forEach( ( part, index ) => {
			if ( index % 2 === 1 ) {
				const code = el( 'pre', 'ds-chat__code' );
				code.textContent = part.replace( /^[\w-]*\n/, '' ).replace( /\n$/, '' );
				target.append( code );
				return;
			}

			const paragraph = el( 'div', 'ds-chat__text' );

			part.split( /(`[^`\n]+`|\*\*[^*\n]+\*\*)/ ).forEach( ( piece ) => {
				if ( piece.length > 2 && piece[ 0 ] === '`' ) {
					paragraph.append( el( 'code', '', piece.slice( 1, -1 ) ) );
				} else if ( piece.length > 4 && piece.startsWith( '**' ) ) {
					paragraph.append( el( 'strong', '', piece.slice( 2, -2 ) ) );
				} else {
					paragraph.append( document.createTextNode( piece ) );
				}
			} );

			target.append( paragraph );
		} );
	}

	function shortPath( path ) {
		return String( path || '' ).replace( /\\/g, '/' ).split( '/wp-content/' ).pop();
	}

	// A line-by-line "removed / added" view for an Edit.
	function diffBlock( oldText, newText ) {
		const box = el( 'pre', 'ds-chat__diff' );

		String( oldText || '' ).split( '\n' ).forEach( ( line ) => {
			if ( line !== '' || oldText ) {
				box.append( el( 'span', 'is-del', '- ' + line ) );
			}
		} );
		String( newText || '' ).split( '\n' ).forEach( ( line ) => {
			box.append( el( 'span', 'is-add', '+ ' + line ) );
		} );

		return box;
	}

	class ChatPanel {
		constructor( root, getSocketInfo ) {
			this.root = root;
			this.getSocketInfo = getSocketInfo;
			this.socket = null;
			this.sessionId = this.loadSession();
			this.busy = false;
			this.bubble = null;
			this.streamed = new Set();
			this.tools = new Map();

			this.list = root.querySelector( '.ds-chat__list' );
			this.input = root.querySelector( '.ds-chat__input' );
			this.sendBtn = root.querySelector( '.ds-chat__send' );
			this.newBtn = root.querySelector( '.ds-chat__new' );
			this.bashBox = root.querySelector( '.ds-chat__bash' );
			this.statusEl = root.querySelector( '.ds-chat__status' );

			this.sendBtn.addEventListener( 'click', () => ( this.busy ? this.stop() : this.submit() ) );
			this.newBtn.addEventListener( 'click', () => this.reset() );
			this.input.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' && ! event.shiftKey ) {
					event.preventDefault();
					this.submit();
				}
			} );

			this.hint( this.sessionId ? 'Conversation continues from before.' : 'Ask Claude to change your theme.' );
		}

		loadSession() {
			try {
				return window.localStorage.getItem( SESSION_KEY ) || '';
			} catch ( error ) {
				return '';
			}
		}

		saveSession( id ) {
			this.sessionId = id;

			try {
				window.localStorage.setItem( SESSION_KEY, id );
			} catch ( error ) {
				// Fine: the chat just will not survive a reload.
			}
		}

		reset() {
			if ( this.busy ) {
				return;
			}

			this.sessionId = '';

			try {
				window.localStorage.removeItem( SESSION_KEY );
			} catch ( error ) {
				// Nothing to remove.
			}

			this.list.replaceChildren();
			this.hint( 'New chat.' );
		}

		hint( text ) {
			this.list.append( el( 'div', 'ds-chat__hint', text ) );
		}

		scroll() {
			this.list.scrollTop = this.list.scrollHeight;
		}

		setBusy( busy ) {
			this.busy = busy;
			this.sendBtn.textContent = busy ? 'Stop' : 'Send';
			this.statusEl.textContent = busy ? 'Claude is working...' : '';
			this.newBtn.disabled = busy;
		}

		async ensureSocket() {
			if ( this.socket && this.socket.readyState === WebSocket.OPEN ) {
				return true;
			}

			const info = await ds.Api.helper().catch( () => ( { running: false } ) );

			if ( ! info.running ) {
				this.hint( 'The helper is not running. Double-click start-helper.cmd in plugins\\desk-studio\\helper, then send again.' );
				return false;
			}

			return new Promise( ( resolve ) => {
				const socket = new WebSocket(
					'ws://127.0.0.1:' + info.port + '/chat?token=' + encodeURIComponent( info.token )
				);

				socket.onopen = () => {
					this.socket = socket;
					resolve( true );
				};
				socket.onerror = () => resolve( false );
				socket.onmessage = ( event ) => this.onMessage( JSON.parse( event.data ) );
				socket.onclose = () => {
					if ( this.busy ) {
						this.setBusy( false );
						this.hint( 'Connection to the helper was lost.' );
					}
				};
			} );
		}

		async submit() {
			const text = this.input.value.trim();

			if ( ! text || this.busy ) {
				return;
			}

			if ( ! ( await this.ensureSocket() ) ) {
				return;
			}

			this.input.value = '';
			this.list.querySelectorAll( '.ds-chat__hint' ).forEach( ( node ) => node.remove() );
			this.list.append( el( 'div', 'ds-chat__user', text ) );
			this.bubble = null;
			this.setBusy( true );
			this.scroll();

			this.socket.send(
				JSON.stringify( {
					t: 'send',
					text,
					sessionId: this.sessionId,
					allowBash: this.bashBox.checked,
				} )
			);
		}

		stop() {
			if ( this.socket ) {
				this.socket.send( JSON.stringify( { t: 'stop' } ) );
			}
		}

		onMessage( message ) {
			if ( message.t === 'done' ) {
				this.setBusy( false );

				if ( message.code !== 0 && message.error ) {
					this.list.append( el( 'div', 'ds-chat__error', message.error ) );
					this.scroll();
				}

				return;
			}

			if ( message.t === 'event' ) {
				this.onEvent( message.e );
			}
		}

		ensureBubble() {
			if ( ! this.bubble ) {
				this.bubble = el( 'div', 'ds-chat__assistant' );
				this.bubble.dataset.raw = '';
				this.list.append( this.bubble );
			}

			return this.bubble;
		}

		addText( text ) {
			const bubble = this.ensureBubble();
			bubble.dataset.raw += text;
			renderMarkdown( bubble, bubble.dataset.raw );
			this.scroll();
		}

		onEvent( event ) {
			if ( event.session_id && event.session_id !== this.sessionId ) {
				this.saveSession( event.session_id );
			}

			if ( event.type === 'stream_event' && event.event ) {
				const inner = event.event;

				if ( inner.type === 'message_start' && inner.message ) {
					this.streamed.add( inner.message.id );
					this.bubble = null;
				} else if ( inner.type === 'content_block_delta' && inner.delta && inner.delta.type === 'text_delta' ) {
					this.addText( inner.delta.text );
				}

				return;
			}

			if ( event.type === 'assistant' && event.message && Array.isArray( event.message.content ) ) {
				const wasStreamed = this.streamed.has( event.message.id );

				event.message.content.forEach( ( block ) => {
					if ( block.type === 'text' && ! wasStreamed && block.text ) {
						this.bubble = null;
						this.addText( block.text );
					} else if ( block.type === 'tool_use' ) {
						this.addTool( block );
					}
				} );

				this.bubble = null;
				return;
			}

			if ( event.type === 'user' && event.message && Array.isArray( event.message.content ) ) {
				event.message.content.forEach( ( block ) => {
					if ( block.type === 'tool_result' ) {
						this.finishTool( block );
					}
				} );
				return;
			}

			if ( event.type === 'result' ) {
				if ( event.is_error && event.result ) {
					this.list.append( el( 'div', 'ds-chat__error', String( event.result ) ) );
				}

				const denied = ( event.permission_denials || [] ).map( ( item ) => item.tool_name );

				if ( denied.length ) {
					this.list.append(
						el(
							'div',
							'ds-chat__error',
							'Claude wanted to use ' + [ ...new Set( denied ) ].join( ', ' ) + ' but it is not allowed. Tick "Allow commands" below and ask again.'
						)
					);
				}

				this.scroll();
			}
		}

		addTool( block ) {
			const input = block.input || {};
			const card = el( 'details', 'ds-chat__tool' );
			const summary = el( 'summary' );
			const mark = el( 'span', 'ds-chat__mark', '...' );
			let label = block.name;

			if ( input.file_path ) {
				label += ' ' + shortPath( input.file_path );
			} else if ( input.command ) {
				label += ' ' + String( input.command ).slice( 0, 80 );
			} else if ( input.pattern ) {
				label += ' ' + input.pattern;
			}

			summary.append( mark, document.createTextNode( ' ' + label ) );
			card.append( summary );

			if ( block.name === 'Edit' ) {
				card.append( diffBlock( input.old_string, input.new_string ) );
				card.open = true;
			} else if ( block.name === 'Write' ) {
				const lines = String( input.content || '' ).split( '\n' ).length;
				card.append( el( 'div', 'ds-chat__note', lines + ' lines written' ) );
			} else if ( block.name === 'Bash' && input.command ) {
				card.append( el( 'pre', 'ds-chat__code', input.command ) );
			}

			this.list.append( card );
			this.tools.set( block.id, { card, mark } );
			this.scroll();
		}

		finishTool( block ) {
			const tool = this.tools.get( block.tool_use_id );

			if ( ! tool ) {
				return;
			}

			tool.mark.textContent = block.is_error ? 'x' : 'ok';
			tool.card.classList.toggle( 'is-error', Boolean( block.is_error ) );

			if ( block.is_error ) {
				const content = Array.isArray( block.content )
					? block.content.map( ( part ) => part.text || '' ).join( '\n' )
					: String( block.content || '' );
				tool.card.append( el( 'div', 'ds-chat__note', content.slice( 0, 300 ) ) );
			}
		}
	}

	ds.ChatPanel = ChatPanel;
} )( window.DeskStudio );
