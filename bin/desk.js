#!/usr/bin/env node
/**
 * desk: sets up a Local site with the Desk tools from this kit.
 *
 *   desk new   (in Local's "Open site shell", so `wp` talks to that site's database)
 *
 * It links Studio (a junction, one Studio for every site), copies the runtime and the starter theme
 * (each site owns its copies), and activates them. It never overwrites: an existing folder is skipped.
 * Git and GitHub are done afterwards by Studio's "Set up this site" screen.
 */
'use strict';

const fs = require( 'fs' );
const path = require( 'path' );
const { execSync } = require( 'child_process' );

const KIT = path.resolve( __dirname, '..' );

const say = ( text ) => console.log( text );
const fail = ( text ) => {
	console.error( '\n' + text );
	process.exit( 1 );
};

/** The site's wp-content: the current folder, or one inside it (Local's shell opens in app/public). */
function findWpContent() {
	const here = process.cwd();
	const candidates = [ here, path.join( here, 'wp-content' ), path.join( here, 'app', 'public', 'wp-content' ) ];
	const found = candidates.find( ( dir ) => path.basename( dir ) === 'wp-content' && fs.existsSync( path.join( dir, 'plugins' ) ) );

	if ( ! found ) {
		fail( 'No wp-content folder here. Run this in Local: right-click the site > Open site shell.' );
	}
	if ( path.resolve( found ).toLowerCase().startsWith( KIT.toLowerCase() ) ) {
		fail( 'This is the kit itself, not a site.' );
	}
	return found;
}

/** Brings the kit up to date. A failure (offline, local changes) only warns. */
function pullKit() {
	try {
		execSync( 'git pull --ff-only -q', { cwd: KIT, stdio: 'pipe' } );
		say( '  kit       up to date' );
	} catch ( error ) {
		say( '  kit       not updated (' + String( error.stderr || error.message ).trim().split( '\n' )[ 0 ] + '), using it as it is' );
	}
}

/** plugins/desk-studio -> kit/studio. A junction needs no admin rights. */
function linkStudio( wpContent ) {
	const link = path.join( wpContent, 'plugins', 'desk-studio' );
	const target = path.join( KIT, 'studio' );

	if ( fs.existsSync( link ) ) {
		let real = '';
		try {
			real = fs.realpathSync( link );
		} catch ( e ) {}
		const same = real.toLowerCase() === fs.realpathSync( target ).toLowerCase();
		say( same ? '  studio    already linked' : '  studio    SKIPPED: plugins/desk-studio is a real folder, not a link to the kit. Move it away and run again.' );
		return same;
	}

	fs.symlinkSync( target, link, 'junction' );
	say( '  studio    linked to ' + target );
	return true;
}

/** Copies a kit folder into the site, unless the site already has one. */
function copyIn( from, to, label ) {
	if ( fs.existsSync( to ) ) {
		say( '  ' + label.padEnd( 9 ) + ' already there, kept as it is' );
		return;
	}
	fs.cpSync( from, to, { recursive: true } );
	say( '  ' + label.padEnd( 9 ) + ' copied' );
}

/** Runs WordPress's command line tool. Local's site shell puts `wp` on the path for that site. */
function wp( args ) {
	try {
		execSync( 'wp ' + args, { stdio: 'pipe' } );
		return true;
	} catch ( error ) {
		say( '            wp ' + args + ' failed: ' + String( error.stderr || error.message ).trim().split( '\n' )[ 0 ] );
		return false;
	}
}

function runtimeVersion( dir ) {
	const file = path.join( dir, 'desk-runtime.php' );
	const match = fs.existsSync( file ) && fs.readFileSync( file, 'utf8' ).match( /DESK_RUNTIME_VERSION',\s*'([^']+)'/ );
	return match ? match[ 1 ] : '?';
}

/**
 * wp-content/CLAUDE.md: points Claude Code at Studio's notes by their REAL path. Claude Code does not
 * follow the junction (an @plugins/desk-studio/CLAUDE.md import loaded nothing).
 */
function writeClaudeNotes( wpContent ) {
	const file = path.join( wpContent, 'CLAUDE.md' );

	if ( fs.existsSync( file ) ) {
		say( '  notes     CLAUDE.md already there, kept as it is' );
		return;
	}
	// Then the theme's own build rules (tokens first, BEM, plain blocks), which ship with the theme.
	fs.writeFileSync( file, '@' + path.join( KIT, 'studio', 'CLAUDE.md' ).split( path.sep ).join( '/' ) + '\n@themes/desk-theme/CLAUDE.md\n' );
	say( '  notes     CLAUDE.md points Claude Code at Studio\'s notes' );
}

function newSite() {
	const wpContent = findWpContent();
	say( '\nSetting up ' + wpContent + '\n' );

	pullKit();
	const linked = linkStudio( wpContent );
	copyIn( path.join( KIT, 'runtime' ), path.join( wpContent, 'plugins', 'desk-runtime' ), 'runtime' );
	say( '            version ' + runtimeVersion( path.join( wpContent, 'plugins', 'desk-runtime' ) ) );
	copyIn( path.join( KIT, 'theme-starter' ), path.join( wpContent, 'themes', 'desk-theme' ), 'theme' );
	writeClaudeNotes( wpContent );

	say( '' );
	const active = wp( 'plugin activate desk-runtime' ) & ( linked ? wp( 'plugin activate desk-studio' ) : 0 ) & wp( 'theme activate desk-theme' );
	say( active ? '  activated desk-runtime, desk-studio, desk-theme' : '  some activations failed: activate them in WP admin > Plugins / Appearance' );

	say( '\nDone. Open Studio in WP admin to finish (Git, GitHub, design).\n' );
}

const command = process.argv[ 2 ];
if ( 'new' === command ) {
	newSite();
} else {
	say( 'desk new   set up this Local site with Studio, the runtime and the starter theme (run in Local\'s site shell)' );
}
