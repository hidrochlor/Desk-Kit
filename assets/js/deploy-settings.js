( function ( ds ) {
	'use strict';

	// Settings > Deploy: where Studio sends the site, and what a deploy sends (switches: theme,
	// Runtime, pages, posts, Content hub items, uploads; all on except uploads). Stored for this
	// laptop (a WordPress option), not in the repo.
	class DeploySettings {
		constructor( el ) {
			this.el = el;
			this.status = el.querySelector( '.ds-dset__status' );
			this.liveOn = el.querySelector( '.ds-dset__live-on' );
			this.repo = el.querySelector( '.ds-dset__repo' );
			this.sends = el.querySelectorAll( '[data-send]' );
			this.githubPill = el.querySelector( '[data-pill="github"]' );
			this.fields = {};

			[ 'staging', 'live' ].forEach( ( target ) => {
				this.fields[ target ] = {
					url: el.querySelector( '.ds-dset__' + target ),
					pill: el.querySelector( '[data-pill="' + target + '"]' ),
				};
				el.querySelector( '.ds-dset__check-' + target ).addEventListener( 'click', () => this.checkSite( target, true ) );
			} );

			el.querySelector( '.ds-dset__save' ).addEventListener( 'click', () => this.save() );
			el.querySelector( '.ds-dset__check-github' ).addEventListener( 'click', () => this.githubButton() );
			this.repo.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					event.preventDefault();
					this.githubButton();
				}
			} );
			this.currentRepo = '';
			this.liveOn.addEventListener( 'change', () => this.showLive() );
		}

		async open() {
			this.say( '' );
			this.pill( this.githubPill, 'Not checked', '' );
			Object.values( this.fields ).forEach( ( field ) => this.pill( field.pill, 'Not checked', '' ) );

			let settings = null;

			try {
				settings = await ds.Api.deploySettings();
				this.fill( settings );
			} catch ( error ) {
				this.say( error.message || 'Could not read the settings.', true );
			}

			// Each check is one request; the Api queue runs at most two at once.
			this.checkGithub();

			if ( settings && settings.stagingUrl ) {
				this.checkSite( 'staging', false );
			}

			if ( settings && settings.liveOn && settings.liveUrl ) {
				this.checkSite( 'live', false );
			}
		}

		fill( settings ) {
			this.fields.staging.url.value = settings.stagingUrl || '';
			this.fields.live.url.value = settings.liveUrl || '';
			this.liveOn.checked = Boolean( settings.liveOn );
			this.sends.forEach( ( box ) => {
				box.checked = Boolean( settings.sends && settings.sends[ box.dataset.send ] );
			} );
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
				this.showRepo( await ds.Api.deployGithub() );
			} catch ( error ) {
				this.pill( this.githubPill, 'Not reachable', 'is-bad' );
				this.say( error.message || 'GitHub did not answer.', true );
			}
		}

		showRepo( info ) {
			this.currentRepo = info.repo;
			this.repo.value = info.repo;
			this.el.querySelector( '.ds-dset__branch' ).textContent = info.branch || 'main';
			this.pill( this.githubPill, 'Connected', 'is-ok' );
		}

		// Check: the same repository is checked; another one (a new site) is switched to, after asking.
		async githubButton() {
			const typed = this.repo.value.trim().replace( /^https?:\/\/(?:[^@/]+@)?github\.com\//i, '' ).replace( /\.git\/?$/i, '' );

			if ( ! typed || typed.toLowerCase() === this.currentRepo.toLowerCase() ) {
				this.checkGithub();
				return;
			}

			if ( ! window.confirm( 'Send this site to github.com/' + typed + ' from now on?\n\nThe repository must already exist on GitHub (private, empty for a new site). The next deploy pushes this site\'s files there.' ) ) {
				this.repo.value = this.currentRepo;
				return;
			}

			this.pill( this.githubPill, 'Switching…', '' );

			try {
				this.showRepo( await ds.Api.deployRepo( typed ) );
				this.say( 'This site now deploys to github.com/' + typed + '. In hPanel, connect the Hostinger site to the same repository.' );
			} catch ( error ) {
				this.pill( this.githubPill, 'Not changed', 'is-bad' );
				this.say( error.message || 'Could not switch the repository.', true );
			}
		}

		// Does the site answer, has a deploy reached it? From the Check button it saves first
		// (the address as typed); when the tab opens it checks what is saved.
		async checkSite( target, saveFirst ) {
			const field = this.fields[ target ];

			if ( ! field.url.value.trim() ) {
				this.pill( field.pill, 'No address', 'is-bad' );
				return;
			}

			if ( saveFirst && ! ( await this.save() ) ) {
				return;
			}

			this.pill( field.pill, 'Checking…', '' );

			try {
				const site = await ds.Api.deploySite( field.url.value );

				if ( ! site.answers ) {
					this.pill( field.pill, 'Answered ' + site.code, 'is-bad' );
				} else {
					this.pill( field.pill, site.deployed ? 'Connected' : 'Site answers, no deploy yet', 'is-ok' );
				}
			} catch ( error ) {
				this.pill( field.pill, 'Not reachable', 'is-bad' );
				this.say( error.message || 'The site did not answer.', true );
			}
		}

		// Resolves true when saved.
		async save() {
			this.say( 'Saving…' );

			const sends = {};

			this.sends.forEach( ( box ) => {
				sends[ box.dataset.send ] = box.checked;
			} );

			try {
				this.fill(
					await ds.Api.saveDeploySettings( {
						stagingUrl: this.fields.staging.url.value,
						liveUrl: this.fields.live.url.value,
						liveOn: this.liveOn.checked,
						sends,
					} )
				);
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
