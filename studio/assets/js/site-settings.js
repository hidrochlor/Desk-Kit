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

			// Runtime plugin: this site's version against the kit's, Update when the kit is newer.
			this.runtime = {
				site: el.querySelector( '.ds-runtime__site' ),
				kit: el.querySelector( '.ds-runtime__kit' ),
				note: el.querySelector( '.ds-runtime__note' ),
				button: el.querySelector( '.ds-runtime__update' ),
			};
			this.runtime.button.addEventListener( 'click', () => this.updateRuntime() );
		}

		showRuntime( info ) {
			const r = this.runtime;

			r.site.textContent = info.site || 'none';
			r.kit.textContent = info.kit || '–';
			r.button.hidden = info.state !== 'update';
			r.note.textContent = info.message + ( info.changed && info.changed.length && info.state !== 'same' ? ' Files: ' + info.changed.join( ', ' ) : '' );
			r.note.classList.toggle( 'is-error', info.state === 'newer' || info.state === 'edited' );
		}

		async updateRuntime() {
			this.runtime.button.disabled = true;
			this.runtime.note.textContent = 'Updating…';

			try {
				const info = await ds.Api.updateRuntime();

				this.showRuntime( info );
				this.runtime.note.textContent = 'Updated to ' + info.site + ( info.commit ? ', committed. Deploy to send it.' : '.' );
			} catch ( error ) {
				this.runtime.note.textContent = error.message || 'Could not update.';
				this.runtime.note.classList.add( 'is-error' );
			} finally {
				this.runtime.button.disabled = false;
			}
		}

		async open() {
			this.say( '' );

			ds.Api.runtime().then( ( info ) => this.showRuntime( info ) ).catch( ( error ) => {
				this.runtime.note.textContent = error.message || 'Could not read the runtime version.';
			} );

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
