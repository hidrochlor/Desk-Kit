( function ( ds ) {
	'use strict';

	// Settings > Deploy: where Studio sends the site. Stored for this laptop (a WordPress option),
	// not in the repo. GitHub: the repository the site folder already pushes to. Staging and live:
	// the addresses Studio reads deploy.json from to see that a deploy arrived, and the WordPress
	// user + Application Password the content push signs in with (the password never comes back
	// to the browser: only whether one is saved).
	class DeploySettings {
		constructor( el ) {
			this.el = el;
			this.status = el.querySelector( '.ds-dset__status' );
			this.liveOn = el.querySelector( '.ds-dset__live-on' );
			this.repo = el.querySelector( '.ds-dset__repo' );
			this.fields = {};

			[ 'staging', 'live' ].forEach( ( target ) => {
				this.fields[ target ] = {
					url: el.querySelector( '.ds-dset__' + target ),
					user: el.querySelector( '.ds-dset__' + target + '-user' ),
					pass: el.querySelector( '.ds-dset__' + target + '-pass' ),
					note: el.querySelector( '[data-pass="' + target + '"]' ),
					pill: el.querySelector( '[data-pill="' + target + '"]' ),
				};
				el.querySelector( '.ds-dset__check-' + target ).addEventListener( 'click', () => this.checkSite( target ) );
			} );

			this.githubPill = el.querySelector( '[data-pill="github"]' );
			el.querySelector( '.ds-dset__save' ).addEventListener( 'click', () => this.save() );
			el.querySelector( '.ds-dset__check-github' ).addEventListener( 'click', () => this.checkGithub() );
			this.liveOn.addEventListener( 'change', () => this.showLive() );
		}

		async open() {
			this.say( '' );
			this.pill( this.githubPill, 'Not checked', '' );
			Object.values( this.fields ).forEach( ( field ) => this.pill( field.pill, 'Not checked', '' ) );

			try {
				this.fill( await ds.Api.deploySettings() );
			} catch ( error ) {
				this.say( error.message || 'Could not read the settings.', true );
			}

			this.checkGithub();
		}

		fill( settings ) {
			Object.entries( this.fields ).forEach( ( [ target, field ] ) => {
				const saved = Boolean( settings[ target + 'PassSet' ] );

				field.url.value = settings[ target + 'Url' ] || '';
				field.user.value = settings[ target + 'User' ] || '';
				field.pass.value = '';
				field.pass.placeholder = saved ? 'Saved. Leave empty to keep it' : 'xxxx xxxx xxxx xxxx xxxx xxxx';
				field.note.textContent = saved ? '(saved)' : '';
				field.saved = saved;
			} );

			this.liveOn.checked = Boolean( settings.liveOn );
			this.showLive();
		}

		showLive() {
			this.el.querySelector( '.ds-dset__live-fields' ).hidden = ! this.liveOn.checked;

			if ( ! this.liveOn.checked ) {
				this.pill( this.fields.live.pill, 'Not set up', '' );
			}
		}

		async checkGithub() {
			this.pill( this.githubPill, 'Checking…', '' );

			try {
				const info = await ds.Api.deployGithub();

				this.repo.textContent = info.repo;
				this.el.querySelector( '.ds-dset__branch' ).textContent = info.branch;
				this.pill( this.githubPill, 'Connected', 'is-ok' );
			} catch ( error ) {
				this.pill( this.githubPill, 'Not reachable', 'is-bad' );
				this.say( error.message || 'GitHub did not answer.', true );
			}
		}

		// Saves first (so a newly typed password is used), then: does the site answer, and can
		// Studio sign in for the content push?
		async checkSite( target ) {
			const field = this.fields[ target ];

			if ( ! field.url.value.trim() ) {
				this.pill( field.pill, 'No address', 'is-bad' );
				return;
			}

			if ( ! ( await this.save() ) ) {
				return;
			}

			this.pill( field.pill, 'Checking…', '' );

			let site;

			try {
				site = await ds.Api.deploySite( field.url.value );
			} catch ( error ) {
				this.pill( field.pill, 'Not reachable', 'is-bad' );
				this.say( error.message || 'The site did not answer.', true );
				return;
			}

			if ( ! site.answers ) {
				this.pill( field.pill, 'Answered ' + site.code, 'is-bad' );
				return;
			}

			const files = site.deployed ? 'Files deployed' : 'Site answers, no deploy yet';

			if ( ! field.user.value.trim() || ! field.saved ) {
				this.pill( field.pill, files, 'is-ok' );
				this.say( 'Add a user and an Application Password to send content to ' + target + '.' );
				return;
			}

			try {
				const hello = await ds.Api.contentHello( target );

				this.pill( field.pill, files + ' · signed in as ' + hello.user, 'is-ok' );
				this.say( ( target === 'live' ? 'Live' : 'Staging' ) + ' runs Desk Runtime ' + hello.version + '.' );
			} catch ( error ) {
				this.pill( field.pill, files + ' · sign-in failed', 'is-bad' );
				this.say( error.message || 'Could not sign in.', true );
			}
		}

		// Resolves true when saved.
		async save() {
			this.say( 'Saving…' );

			const data = { liveOn: this.liveOn.checked };

			Object.entries( this.fields ).forEach( ( [ target, field ] ) => {
				data[ target + 'Url' ] = field.url.value;
				data[ target + 'User' ] = field.user.value;

				// Only a newly typed password is sent; empty keeps the saved one.
				if ( field.pass.value.trim() ) {
					data[ target + 'Pass' ] = field.pass.value;
				}
			} );

			try {
				this.fill( await ds.Api.saveDeploySettings( data ) );
				this.say( 'Saved for this laptop.' );
				return true;
			} catch ( error ) {
				this.say( error.message || 'Could not save.', true );
				return false;
			}
		}

		pill( pill, text, state ) {
			pill.textContent = text;
			pill.className = 'ds-deploy__pill ' + state;
		}

		say( message, isError = false ) {
			this.status.textContent = message;
			this.status.classList.toggle( 'is-error', isError );
		}
	}

	ds.DeploySettings = DeploySettings;
} )( window.DeskStudio );
