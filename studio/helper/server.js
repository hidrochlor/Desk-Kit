'use strict';

/**
 * Desk Studio helper: runs the Claude terminal for the Studio page.
 *
 * - Listens on 127.0.0.1 only (nothing outside this computer can connect).
 * - A random token is made at start and written to .token. Studio's PHP page reads
 *   it and hands it to the browser. A connection without the token is refused.
 * - The page's address must be a local one (.local, .test, .localhost, localhost).
 * - Starts `claude` inside wp-content and passes the keys back and forth.
 */

const fs = require( 'fs' );
const os = require( 'os' );
const path = require( 'path' );
const http = require( 'http' );
const crypto = require( 'crypto' );

const pty = require( 'node-pty' );
const { WebSocketServer } = require( 'ws' );

const PORT = Number( process.env.DESK_PORT ) || 7681;
const HOST = '127.0.0.1';
const TOKEN_FILE = path.join( __dirname, '.token' );
// helper -> desk-studio -> plugins -> wp-content
const WORKDIR = process.env.DESK_CWD || path.resolve( __dirname, '..', '..', '..' );
const LOCAL_HOST = /(^|\.)(local|test|localhost)$|^localhost$/;

/**
 * Studio starts the helper from Local's PHP, which runs with almost no environment
 * (no PATH, APPDATA, ...). Rebuild what a normal Windows login has, so claude is
 * found and runs with the user's own settings and tools (git, node, ...).
 */
function restoreWindowsEnv() {
	if ( process.platform !== 'win32' ) {
		return;
	}

	const env = process.env;
	const home = os.homedir();
	const defaults = {
		SystemRoot: 'C:\\Windows',
		windir: env.SystemRoot || 'C:\\Windows',
		SystemDrive: 'C:',
		ProgramFiles: 'C:\\Program Files',
		'ProgramFiles(x86)': 'C:\\Program Files (x86)',
		ProgramData: 'C:\\ProgramData',
		USERPROFILE: home,
		HOMEDRIVE: home.slice( 0, 2 ),
		HOMEPATH: home.slice( 2 ),
		APPDATA: path.join( home, 'AppData', 'Roaming' ),
		LOCALAPPDATA: path.join( home, 'AppData', 'Local' ),
		TEMP: path.join( home, 'AppData', 'Local', 'Temp' ),
		TMP: path.join( home, 'AppData', 'Local', 'Temp' ),
		USERNAME: os.userInfo().username,
		PATHEXT: '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC',
		ComSpec: 'C:\\Windows\\System32\\cmd.exe',
	};

	for ( const [ name, value ] of Object.entries( defaults ) ) {
		if ( ! env[ name ] ) {
			env[ name ] = value;
		}
	}

	// PATH as Windows stores it: system part, then user part, plus whatever we were given.
	const reg = path.join( env.SystemRoot, 'System32', 'reg.exe' );
	const readPath = ( key ) => {
		try {
			const out = require( 'child_process' ).execFileSync( reg, [ 'query', key, '/v', 'Path' ], { encoding: 'utf8', windowsHide: true } );
			const match = out.match( /Path\s+REG_\w+\s+(.*)/i );
			return match ? match[ 1 ].trim().replace( /%([^%]+)%/g, ( all, name ) => env[ name ] || all ) : '';
		} catch ( error ) {
			return '';
		}
	};

	const parts = [
		env.Path || env.PATH || '',
		readPath( 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment' ),
		readPath( 'HKCU\\Environment' ),
	].join( ';' ).split( ';' ).filter( Boolean );

	const joined = [ ...new Set( parts ) ].join( ';' );
	delete env.PATH;
	env.Path = joined;
}

restoreWindowsEnv();

function isFile( file ) {
	try {
		return fs.statSync( file ).isFile();
	} catch ( error ) {
		return false;
	}
}

// Finds claude.exe on PATH, then in the places the installer uses.
function findClaude() {
	if ( process.env.DESK_COMMAND ) {
		return process.env.DESK_COMMAND;
	}

	const win = process.platform === 'win32';
	const names = win ? [ 'claude.exe', 'claude.cmd' ] : [ 'claude' ];
	const folders = ( process.env.PATH || '' ).split( path.delimiter ).filter( Boolean );

	if ( win ) {
		const home = os.homedir();
		folders.push(
			path.join( home, '.local', 'bin' ),
			path.join( process.env.APPDATA || '', 'SPB_Data', '.local', 'bin' )
		);
	}

	for ( const folder of folders ) {
		for ( const name of names ) {
			const candidate = path.join( folder, name );
			if ( isFile( candidate ) ) {
				return candidate;
			}
		}
	}

	return null;
}

function originAllowed( origin ) {
	try {
		return LOCAL_HOST.test( new URL( origin ).hostname );
	} catch ( error ) {
		return false;
	}
}

const token = crypto.randomBytes( 24 ).toString( 'hex' );
// cwd: the site this helper serves. One helper (port 7681) serves one site at a time; Studio on
// another site sees it is not theirs and restarts it there.
const tokenData = JSON.stringify( { port: PORT, token, pid: process.pid, cwd: WORKDIR } );

// Studio reads .token to know the helper runs. Written once listening, and again if it goes missing.
function writeToken() {
	try {
		if ( ! fs.existsSync( TOKEN_FILE ) || fs.readFileSync( TOKEN_FILE, 'utf8' ) !== tokenData ) {
			fs.writeFileSync( TOKEN_FILE, tokenData );
		}
	} catch ( error ) {
		// Try again on the next round.
	}
}

// With no Studio page connected (terminal or file watcher) for this long, the helper stops itself,
// so closing Studio does not leave it running. Long enough to visit WP admin and come back.
// Files dropped, pasted or picked in Studio's Claude panel (screenshots, notes) are saved here and
// their path is pasted into Claude's prompt. Claude reads images by path.
const ATTACH_DIR = path.join( os.tmpdir(), 'desk-studio-chat' );
const ATTACH_MAX = 20 * 1024 * 1024;

function saveAttachment( name, base64 ) {
	const data = Buffer.from( base64, 'base64' );

	if ( ! data.length || data.length > ATTACH_MAX ) {
		return null;
	}

	fs.mkdirSync( ATTACH_DIR, { recursive: true } );

	const clean = path.basename( String( name || 'file' ) ).replace( /[^\w.-]+/g, '-' ).slice( -80 ) || 'file';
	const stamp = new Date().toISOString().replace( /[-:T]/g, '' ).slice( 0, 14 );
	const file = path.join( ATTACH_DIR, stamp + '-' + crypto.randomBytes( 3 ).toString( 'hex' ) + '-' + clean );

	fs.writeFileSync( file, data );
	return file;
}

const IDLE_MS = Number( process.env.DESK_IDLE_MS ) || 60000;
let idleTimer = null;

function checkIdle() {
	clearTimeout( idleTimer );

	if ( wss.clients.size === 0 ) {
		idleTimer = setTimeout( () => {
			console.log( 'No Studio page connected for ' + IDLE_MS / 1000 + ' s. Stopping.' );
			process.exit( 0 );
		}, IDLE_MS );
	}
}

const command = findClaude();

if ( ! command ) {
	console.error( 'Could not find claude. Run "claude --version" in PowerShell first.' );
	process.exit( 1 );
}

const server = http.createServer( ( request, response ) => {
	response.writeHead( 404 );
	response.end();
} );

const wss = new WebSocketServer( { noServer: true } );

server.on( 'upgrade', ( request, socket, head ) => {
	const url = new URL( request.url, 'http://localhost' );
	const good =
		url.searchParams.get( 'token' ) === token && originAllowed( request.headers.origin || '' );

	if ( ! good ) {
		socket.write( 'HTTP/1.1 403 Forbidden\r\n\r\n' );
		socket.destroy();
		return;
	}

	wss.handleUpgrade( request, socket, head, ( ws ) => wss.emit( 'connection', ws, url ) );
} );

// /watch: tells the Studio page when theme files change on disk.
const watchers = new Set();
let watchTimer = null;

function startWatching() {
	const folders = [ 'themes/desk-theme', 'plugins/desk-runtime/schema' ].map( ( rel ) => path.join( WORKDIR, rel ) );

	folders.forEach( ( folder ) => {
		if ( ! fs.existsSync( folder ) ) {
			return;
		}

		try {
			fs.watch( folder, { recursive: true }, ( event, filename ) => {
				// The compiled stylesheet is written by Studio itself. Reacting to it would loop.
				if ( filename && /(^|[\\/])main\.css$/.test( filename ) ) {
					return;
				}

				clearTimeout( watchTimer );
				watchTimer = setTimeout( () => {
					watchers.forEach( ( client ) => client.readyState === client.OPEN && client.send( '{"t":"changed"}' ) );
				}, 120 );
			} );
		} catch ( error ) {
			console.error( 'Could not watch ' + folder + ': ' + error.message );
		}
	} );
}

wss.on( 'connection', ( ws, url ) => {
	checkIdle();
	ws.on( 'close', checkIdle );

	if ( url.pathname === '/watch' ) {
		watchers.add( ws );
		ws.on( 'close', () => watchers.delete( ws ) );
		return;
	}

	const cols = Number( url.searchParams.get( 'cols' ) ) || 100;
	const rows = Number( url.searchParams.get( 'rows' ) ) || 30;

	const shell = pty.spawn( command, [], {
		name: 'xterm-256color',
		cols,
		rows,
		cwd: WORKDIR,
		env: process.env,
	} );

	shell.onData( ( data ) => {
		if ( ws.readyState === ws.OPEN ) {
			ws.send( data );
		}
	} );

	shell.onExit( ( { exitCode } ) => {
		if ( ws.readyState === ws.OPEN ) {
			ws.send( '\r\n[claude exited with code ' + exitCode + ']\r\n' );
			ws.close();
		}
	} );

	ws.on( 'message', ( raw ) => {
		let message;

		try {
			message = JSON.parse( raw.toString() );
		} catch ( error ) {
			return;
		}

		if ( message.t === 'in' && typeof message.d === 'string' ) {
			shell.write( message.d );
		} else if ( message.t === 'attach' && typeof message.data === 'string' ) {
			let file = null;

			try {
				file = saveAttachment( message.name, message.data );
			} catch ( error ) {
				file = null;
			}

			if ( file ) {
				// As a paste, so Claude Code turns an image path into an attached image and nothing is sent yet.
				shell.write( '\x1b[200~' + ( /\s/.test( file ) ? '"' + file + '"' : file ) + '\x1b[201~ ' );
			}
		} else if ( message.t === 'resize' && message.cols > 0 && message.rows > 0 ) {
			shell.resize( Math.floor( message.cols ), Math.floor( message.rows ) );
		}
	} );

	ws.on( 'close', () => {
		try {
			shell.kill();
		} catch ( error ) {
			// Already gone.
		}
	} );
} );

server.on( 'error', ( error ) => {
	if ( error.code === 'EADDRINUSE' ) {
		console.error( 'Port ' + PORT + ' is already in use (another helper is running?). Not starting a second one.' );
	} else {
		console.error( 'Helper error: ' + error.message );
	}

	process.exit( 1 );
} );

let listening = false;

server.listen( PORT, HOST, () => {
	listening = true;
	writeToken();
	setInterval( writeToken, 3000 );
	startWatching();
	checkIdle();
	console.log( new Date().toLocaleString() + ' Desk Studio helper running on ' + HOST + ':' + PORT );
	console.log( 'Starting: ' + command );
	console.log( 'In folder: ' + WORKDIR );
	console.log( 'Stops by itself ' + IDLE_MS / 1000 + ' s after the last Studio page closes.' );
} );

// Remove .token only if it is ours (a helper that failed to start must not remove the running one's).
process.on( 'exit', () => {
	try {
		if ( listening && fs.readFileSync( TOKEN_FILE, 'utf8' ) === tokenData ) {
			fs.unlinkSync( TOKEN_FILE );
		}
	} catch ( error ) {
		// Fine.
	}
} );
process.on( 'SIGINT', () => process.exit( 0 ) );
