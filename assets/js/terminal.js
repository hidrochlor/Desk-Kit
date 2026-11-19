( function ( ds ) {
	'use strict';

	// The right panel: a terminal that talks to the local helper, which runs `claude`.
	// Studio starts the helper itself (no start-helper.cmd): the Start button, Settings > Claude,
	// or "Start automatically when Studio opens".
	class Terminal {
		constructor( container, statusEl, connectBtn ) {
			this.container = container;
			this.statusEl = statusEl;
			this.connectBtn = connectBtn;
			this.socket = null;

			this.term = new window.Terminal( {
				fontFamily: 'Consolas, ui-monospace, monospace',
				fontSize: 13,
				cursorBlink: true,
				theme: { background: '#17171a' },
			} );
			this.fit = new window.FitAddon.FitAddon();
			this.term.loadAddon( this.fit );
			this.term.open( container );

			this.term.onData( ( data ) => this.send( { t: 'in', d: data } ) );

			new ResizeObserver( () => this.resize() ).observe( container );
			connectBtn.addEventListener( 'click', () => this.connect( { start: true } ) );

			this.connect();
		}

		resize() {
			try {
				this.fit.fit();
			} catch ( error ) {
				return;
			}

			this.send( { t: 'resize', cols: this.term.cols, rows: this.term.rows } );
		}

		send( message ) {
			if ( this.socket && this.socket.readyState === WebSocket.OPEN ) {
				this.socket.send( JSON.stringify( message ) );
			}
		}

		setStatus( text, isError = false ) {
			this.statusEl.textContent = text;
			this.statusEl.classList.toggle( 'is-error', isError );
		}

		disconnect() {
			if ( this.socket ) {
				this.socket.onclose = null;
				this.socket.close();
				this.socket = null;
			}
		}

		// The helper was stopped from Settings.
		stopped() {
			this.disconnect();
			this.term.reset();
			this.term.writeln( 'Claude is off. Press Start above to turn it on.' );
			this.setStatus( 'Claude is off.' );
			this.connectBtn.textContent = 'Start';
		}

		// Connects to the helper. start: start the helper first when it is not running (the button,
		// Settings > Claude). When Studio opens, it starts only if "Start automatically" is on.
		async connect( { start = false } = {} ) {
			this.disconnect();
			this.term.reset();
			this.setStatus( 'Connecting...' );

			let info;

			try {
				info = await ds.Api.helper();

				if ( ! info.running && ( start || info.autostart ) ) {
					this.setStatus( 'Starting Claude...' );
					this.term.writeln( 'Starting the Claude helper...' );
					info = await ds.Api.helperAction( 'start' );
				}
			} catch ( error ) {
				this.setStatus( 'Could not start the helper.', true );
				this.term.writeln( error.message || 'Could not start the helper.' );
				this.connectBtn.textContent = 'Start';
				return;
			}

			if ( ! info.running ) {
				this.setStatus( 'Claude is off.' );
				this.term.writeln( 'Claude is off. Press Start above,' );
				this.term.writeln( 'or turn on "Start automatically" in Settings > Claude.' );
				this.connectBtn.textContent = 'Start';
				return;
			}

			this.connectBtn.textContent = 'Connect';

			try {
				this.fit.fit();
			} catch ( error ) {
				// Panel not sized yet.
			}

			const url =
				'ws://127.0.0.1:' + info.port +
				'/?token=' + encodeURIComponent( info.token ) +
				'&cols=' + this.term.cols + '&rows=' + this.term.rows;

			const socket = new WebSocket( url );
			this.socket = socket;

			socket.onopen = () => {
				this.setStatus( 'Connected' );
				this.term.focus();
			};
			socket.onmessage = ( event ) => this.term.write( event.data );
			socket.onclose = () => this.setStatus( 'Disconnected. Press Connect.', true );
			socket.onerror = () => this.setStatus( 'Helper refused the connection. Restart it in Settings > Claude.', true );
		}
	}

	ds.Terminal = Terminal;
} )( window.DeskStudio );
