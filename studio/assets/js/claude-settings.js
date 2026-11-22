( function ( ds ) {
	'use strict';

	// Settings > Claude: start and stop the terminal helper from Studio, and whether it starts by
	// itself when Studio opens. Replaces double-clicking helper/start-helper.cmd.
	class ClaudeSettings {
		// terminal: the Terminal, so it connects or shows "off" when the helper changes.
		constructor( el, terminal ) {
			this.terminal = terminal;
			this.state = el.querySelector( '.ds-claude__state' );
			this.status = el.querySelector( '.ds-claude__status' );
			this.auto = el.querySelector( '.ds-claude__auto' );
			this.startBtn = el.querySelector( '.ds-claude__start' );
			this.stopBtn = el.querySelector( '.ds-claude__stop' );

			this.startBtn.addEventListener( 'click', () => this.start() );
			this.stopBtn.addEventListener( 'click', () => this.stop() );
			this.auto.addEventListener( 'change', () => this.setAuto() );
		}

		async open() {
			this.say( '' );

			try {
				this.show( await ds.Api.helper() );
			} catch ( error ) {
				this.say( error.message || 'Could not read the helper status.', true );
			}
		}

		show( info ) {
			this.state.textContent = info.running ? 'Running' : 'Off';
			this.state.classList.toggle( 'is-on', info.running );
			this.auto.checked = Boolean( info.autostart );
			this.startBtn.disabled = info.running;
			this.stopBtn.disabled = ! info.running;

			if ( ! info.running && info.log ) {
				this.say( 'Last log lines: ' + info.log );
			}
		}

		async start() {
			this.startBtn.disabled = true;
			this.say( 'Starting... (the first time it installs its files, which can take a minute)' );

			try {
				this.show( await ds.Api.helperAction( 'start' ) );
				this.say( 'Started.' );
				this.terminal.connect();
			} catch ( error ) {
				this.startBtn.disabled = false;
				this.say( error.message || 'Could not start the helper.', true );
			}
		}

		async stop() {
			this.stopBtn.disabled = true;

			try {
				this.show( await ds.Api.helperAction( 'stop' ) );
				this.say( 'Stopped.' );
				this.terminal.stopped();
			} catch ( error ) {
				this.stopBtn.disabled = false;
				this.say( error.message || 'Could not stop the helper.', true );
			}
		}

		async setAuto() {
			try {
				this.show( await ds.Api.helperAction( 'autostart', { on: this.auto.checked } ) );
				this.say( this.auto.checked ? 'Claude will start when Studio opens.' : 'Claude starts only when you press Start.' );
			} catch ( error ) {
				this.say( error.message || 'Could not save.', true );
			}
		}

		say( message, isError = false ) {
			this.status.textContent = message;
			this.status.classList.toggle( 'is-error', isError );
		}
	}

	ds.ClaudeSettings = ClaudeSettings;
} )( window.DeskStudio );
