( function ( ds ) {
	'use strict';

	// Settings > Site: switches for the live site, saved in plugins/desk-runtime/settings.json
	// (the Runtime plugin reads them, and they deploy with it): safe SVG uploads.
	class SiteSettings {
		constructor( el ) {
			// Setting key -> its checkbox.
			this.boxes = {
				svgUploads: el.querySelector( '.ds-site__svg' ),
			};
			this.status = el.querySelector( '.ds-site__status' );
			el.querySelector( '.ds-site__save' ).addEventListener( 'click', () => this.save() );
		}

		async open() {
			this.say( '' );

			try {
				const settings = await ds.Api.siteSettings();

				Object.entries( this.boxes ).forEach( ( [ key, box ] ) => {
					box.checked = Boolean( settings[ key ] );
				} );
			} catch ( error ) {
				this.say( error.message || 'Could not read the settings.', true );
			}
		}

		async save() {
			this.say( 'Saving...' );

			const values = {};

			Object.entries( this.boxes ).forEach( ( [ key, box ] ) => {
				values[ key ] = box.checked;
			} );

			try {
				await ds.Api.saveSiteSettings( values );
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
