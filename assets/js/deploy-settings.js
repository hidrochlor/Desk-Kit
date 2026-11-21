( function ( ds ) {
	'use strict';

	// Settings > Deploy: where Studio sends the site. Stored for this laptop (a WordPress option),
	// not in the repo. GitHub: the repository the site folder already pushes to. Staging and live:
	// the addresses Studio reads deploy.json from to see that a deploy arrived.
	class DeploySettings {
		constructor( el ) {
			this.el = el;
			this.status = el.querySelector( '.ds-dset__status' );
			this.staging = el.querySelector( '.ds-dset__staging' );
			this.live = el.querySelector( '.ds-dset__live' );
			this.liveOn = el.querySelector( '.ds-dset__live-on' );
			this.repo = el.querySelector( '.ds-dset__repo' );
			this.pills = {
				github: el.querySelector( '[data-pill="github"]' ),
				staging: el.querySelector( '[data-pill="staging"]' ),
				live: el.querySelector( '[data-pill="live"]' ),
			};

			el.querySelector( '.ds-dset__save' ).addEventListener( 'click', () => this.save() );
			el.querySelector( '.ds-dset__check-github' ).addEventListener( 'click', () => this.checkGithub() );
			el.querySelector( '.ds-dset__check-staging' ).addEventListener( 'click', () => this.checkSite( 'staging', this.staging.value ) );
			el.querySelector( '.ds-dset__check-live' ).addEventListener( 'click', () => this.checkSite( 'live', this.live.value ) );
			this.liveOn.addEventListener( 'change', () => this.showLive() );
		}

		async open() {
			this.say( '' );
			Object.values( this.pills ).forEach( ( pill ) => this.pill( pill, 'Not checked', '' ) );

			try {
				const settings = await ds.Api.deploySettings();

				this.staging.value = settings.stagingUrl;
				this.live.value = settings.liveUrl;
				this.liveOn.checked = Boolean( settings.liveOn );
				this.showLive();
			} catch ( error ) {
				this.say( error.message || 'Could not read the settings.', true );
			}

			this.checkGithub();
		}

		showLive() {
			this.el.querySelector( '.ds-dset__live-fields' ).hidden = ! this.liveOn.checked;

			if ( ! this.liveOn.checked ) {
				this.pill( this.pills.live, 'Not set up', '' );
			}
		}

		async checkGithub() {
			this.pill( this.pills.github, 'Checking…', '' );

			try {
				const info = await ds.Api.deployGithub();

				this.repo.textContent = info.repo;
				this.el.querySelector( '.ds-dset__branch' ).textContent = info.branch;
				this.pill( this.pills.github, 'Connected', 'is-ok' );
			} catch ( error ) {
				this.pill( this.pills.github, 'Not reachable', 'is-bad' );
				this.say( error.message || 'GitHub did not answer.', true );
			}
		}

		async checkSite( key, url ) {
			if ( ! url.trim() ) {
				this.pill( this.pills[ key ], 'No address', 'is-bad' );
				return;
			}

			this.pill( this.pills[ key ], 'Checking…', '' );

			try {
				const info = await ds.Api.deploySite( url );

				if ( ! info.answers ) {
					this.pill( this.pills[ key ], 'Answered ' + info.code, 'is-bad' );
				} else if ( info.deployed ) {
					this.pill( this.pills[ key ], 'Connected', 'is-ok' );
				} else {
					this.pill( this.pills[ key ], 'Site answers, no deploy yet', 'is-ok' );
				}
			} catch ( error ) {
				this.pill( this.pills[ key ], 'Not reachable', 'is-bad' );
				this.say( error.message || 'The site did not answer.', true );
			}
		}

		async save() {
			this.say( 'Saving…' );

			try {
				const saved = await ds.Api.saveDeploySettings( {
					stagingUrl: this.staging.value,
					liveUrl: this.live.value,
					liveOn: this.liveOn.checked,
				} );

				this.staging.value = saved.stagingUrl;
				this.live.value = saved.liveUrl;
				this.say( 'Saved for this laptop.' );
			} catch ( error ) {
				this.say( error.message || 'Could not save.', true );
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
