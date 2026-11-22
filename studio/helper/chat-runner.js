'use strict';

/**
 * Runs one Claude message at a time: `claude -p` with streaming JSON output.
 * The prompt goes in through stdin (no quoting problems on Windows).
 * Conversation memory is kept by Claude itself: we pass back the session id.
 */

const { spawn } = require( 'child_process' );

const STUDIO_NOTES = [
	'You are working inside Desk Studio, a personal WordPress block-theme builder.',
	'The theme is themes/desk-theme. Use native Gutenberg core blocks with BEM class names.',
	'A component called NAME is three files: parts/NAME.html, styles/components/_NAME.scss, assets/js/components/NAME.js.',
	'Edit the SCSS partials, never assets/css/main.css: Studio rebuilds it.',
	'Keep answers short. Say what you changed in one or two sentences.',
].join( ' ' );

class ChatRunner {
	constructor( { command, cwd, send } ) {
		this.command = command;
		this.cwd = cwd;
		this.send = send; // send( object )
		this.child = null;
	}

	get busy() {
		return this.child !== null;
	}

	start( { text, sessionId, allowBash } ) {
		if ( this.child ) {
			return;
		}

		const tools = [ 'Read', 'Glob', 'Grep', 'Edit', 'Write' ];

		if ( allowBash ) {
			tools.push( 'Bash' );
		}

		const args = [
			'-p',
			'--output-format', 'stream-json',
			'--verbose',
			'--include-partial-messages',
			'--permission-mode', 'acceptEdits',
			'--allowedTools', tools.join( ',' ),
			'--append-system-prompt', STUDIO_NOTES,
		];

		if ( sessionId ) {
			args.push( '--resume', sessionId );
		}

		let stderr = '';
		let buffer = '';

		const child = spawn( this.command, args, { cwd: this.cwd, env: process.env, windowsHide: true } );
		this.child = child;

		child.stdout.on( 'data', ( chunk ) => {
			buffer += chunk.toString( 'utf8' );
			let index;

			while ( ( index = buffer.indexOf( '\n' ) ) >= 0 ) {
				const line = buffer.slice( 0, index ).trim();
				buffer = buffer.slice( index + 1 );

				if ( ! line ) {
					continue;
				}

				try {
					this.send( { t: 'event', e: JSON.parse( line ) } );
				} catch ( error ) {
					// Not JSON: ignore.
				}
			}
		} );

		child.stderr.on( 'data', ( chunk ) => {
			stderr += chunk.toString( 'utf8' );
		} );

		child.on( 'error', ( error ) => {
			this.child = null;
			this.send( { t: 'done', code: -1, error: error.message } );
		} );

		child.on( 'close', ( code ) => {
			this.child = null;
			this.send( { t: 'done', code, error: code === 0 ? '' : stderr.trim().slice( -600 ) } );
		} );

		child.stdin.on( 'error', () => {} );
		child.stdin.end( text );
	}

	stop() {
		if ( this.child ) {
			try {
				this.child.kill();
			} catch ( error ) {
				// Already gone.
			}
		}
	}
}

module.exports = { ChatRunner };
