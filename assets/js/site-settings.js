( function ( ds ) {
	'use strict';

	// Settings > Site: switches for the live site, saved in plugins/desk-runtime/settings.json
	// (the Runtime plugin reads them, and they deploy with it). For now: safe SVG uploads.
	class SiteSettings {
		constructor( el ) {
			this.svg = el.querySelector( '.ds-site__svg' );
			this.status = el.querySelector( '.ds-site__status' );
			el.querySelector( '.ds-site__save' ).addEventListener( 'click', () => this.save() );
		}

		async open() {
			this.say( '' );

			try {
				const settings = await ds.Api.siteSettings();
				this.svg.checked = Boolean( settings.svgUploads );
			} catch ( error ) {
				this.say( error.message || 'Could not read the settings.', true );
			}
		}

		async save() {
			this.say( 'Saving...' );

			try {
				await ds.Api.saveSiteSettings( { svgUploads: this.svg.checked } );
				this.say( 'Saved. Deploy to use it on the live site.' );
			} catch ( error ) {
				this.say( error.message || 'Could not save.', true );
			}
		}

		say( message, isError = false ) {
			this.status.textContent = message;
			this.status.classList.toggle( 'is-error', isError );
		}
	}

	ds.SiteSettings = SiteSettings;
} )( window.DeskStudio );
