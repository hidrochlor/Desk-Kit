( function ( ds ) {
	'use strict';

	// Tells Studio when files change on disk (Claude edited something, a pull happened).
	// With the helper running it listens for pushed messages, which costs WordPress nothing.
	// Without the helper it asks WordPress now and then.
	class Watcher {
		constructor( onChange, pollMs = 8000 ) {
			this.onChange = onChange;
			this.pollMs = pollMs;
			this.mutedUntil = 0;
			this.socket = null;

			window.setInterval( () => this.fire(), this.pollMs );
			window.addEventListener( 'focus', () => this.fire() );
			this.connect();
		}

		// Ignore changes for a moment, for example right after Studio saved a file itself.
		mute( ms = 1500 ) {
			this.mutedUntil = Date.now() + ms;
		}

		fire() {
			if ( Date.now() >= this.mutedUntil && ! document.hidden ) {
				this.onChange();
			}
		}

		async connect() {
			let info;

			try {
				info = await ds.Api.helper();
			} catch ( error ) {
				return;
			}

			// Not running yet (Studio may start it soon, from Settings > Claude): look again later.
			if ( ! info.running ) {
				window.setTimeout( () => this.connect(), 10000 );
				return;
			}

			const socket = new WebSocket( 'ws://127.0.0.1:' + info.port + '/watch?token=' + encodeURIComponent( info.token ) );
			let timer = null;

			socket.onmessage = () => {
				window.clearTimeout( timer );
				timer = window.setTimeout( () => this.fire(), 150 );
			};
			socket.onclose = () => {
				this.socket = null;
				window.setTimeout( () => this.connect(), 5000 );
			};
			this.socket = socket;
		}
	}

	ds.Watcher = Watcher;
} )( window.DeskStudio );
