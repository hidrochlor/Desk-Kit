( function ( ds ) {
	'use strict';

	// The right panel: a terminal that talks to the local helper, which runs `claude`.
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
			connectBtn.addEventListener( 'click', () => this.connect() );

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

		async connect() {
			if ( this.socket ) {
				this.socket.onclose = null;
				this.socket.close();
				this.socket = null;
			}

			this.term.reset();
			this.setStatus( 'Connecting...' );

			let info;

			try {
				info = await ds.Api.helper();
			} catch ( error ) {
				this.setStatus( 'Could not ask WordPress.', true );
				return;
			}

			if ( ! info.running ) {
				this.setStatus( 'Helper is not running.', true );
				this.term.writeln( 'The terminal helper is not running.' );
				this.term.writeln( 'Double-click start-helper.cmd in' );
				this.term.writeln( 'wp-content\\plugins\\desk-studio\\helper' );
				this.term.writeln( 'then press Connect.' );
				return;
			}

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
			socket.onerror = () => this.setStatus( 'Helper refused the connection. Restart it.', true );
		}
	}

	ds.Terminal = Terminal;
} )( window.DeskStudio );
