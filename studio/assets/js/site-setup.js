( function ( ds ) {
	'use strict';

	// "Set up this site": shown when Studio opens on a site that `desk new` made and that is not set
	// up yet (design saved + main.css, GitHub repository connected, first push). Each step is one
	// request and safe to run again. "Later" hides it until Settings > Deploy > Set up this site.
	class SiteSetup {
		constructor( root, hooks ) {
			this.hooks = hooks; // { designSaved() }
			this.busy = false;
			this.el = document.createElement( 'div' );
			this.el.className = 'ds-modal ds-setup';
			this.el.hidden = true;
			this.el.innerHTML =
				'<div class="ds-modal__box ds-modal__box--small" role="dialog" aria-label="Set up this site">' +
				'<header class="ds-modal__head"><span>Set up this site</span></header>' +
				'<div class="ds-setup__body">' +
				'<p class="ds-setup__intro">Three steps, once per site. Each can run again if it stops halfway.</p>' +
				'<ol class="ds-setup__steps">' +
				this.step( 'design', 'Standard design', 'Saves Studio\'s standard colors, fonts and sizes, and builds the stylesheet. Change it all in Design later.', '<button type="button" class="ds-btn" data-run="design">Save design</button>' ) +
				this.step( 'git', 'GitHub repository', 'Makes a private repository for this site with the GitHub sign-in Git already has on this laptop.', '<div class="ds-setup__row"><span class="ds-setup__owner">github.com/you/</span><input type="text" class="ds-dset__input ds-setup__name" spellcheck="false"><button type="button" class="ds-btn" data-run="github">Create</button></div>' ) +
				this.step( 'pushed', 'First push', 'Sends the theme, the runtime and uploads to GitHub (branch main). Then connect Hostinger to it: Settings > Deploy.', '<button type="button" class="ds-btn" data-run="push">Push</button>' ) +
				'</ol>' +
				'<p class="ds-setup__status" aria-live="polite"></p>' +
				'</div>' +
				'<footer class="ds-modal__foot"><button type="button" class="ds-btn ds-btn--ghost" data-later>Later</button><button type="button" class="ds-btn ds-btn--primary" data-close hidden>Done</button></footer>' +
				'</div>';
			root.appendChild( this.el );

			this.status = this.el.querySelector( '.ds-setup__status' );
			this.name = this.el.querySelector( '.ds-setup__name' );
			this.el.querySelectorAll( '[data-run]' ).forEach( ( button ) => button.addEventListener( 'click', () => this.run( button.dataset.run ) ) );
			this.name.addEventListener( 'keydown', ( event ) => {
				if ( event.key === 'Enter' ) {
					this.run( 'github' );
				}
			} );
			this.el.querySelector( '[data-later]' ).addEventListener( 'click', () => this.later() );
			this.el.querySelector( '[data-close]' ).addEventListener( 'click', () => this.close() );
		}

		step( key, title, text, action ) {
			return (
				'<li class="ds-setup__step" data-step="' + key + '">' +
				'<span class="ds-setup__mark" aria-hidden="true"></span>' +
				'<div class="ds-setup__text"><strong>' + title + '</strong><span>' + text + '</span>' +
				'<div class="ds-setup__action">' + action + '</div><em class="ds-setup__done"></em></div>' +
				'</li>'
			);
		}

		// At start: shows itself only when the site is not set up and the user did not say Later.
		async openIfNeeded() {
			try {
				const state = await ds.Api.setup();

				if ( state.show ) {
					this.show( state );
				}
			} catch ( error ) {
				// No setup screen is better than a broken start.
			}
		}

		// From Settings > Deploy, any time (also on a site that is set up: it then only shows ticks).
		async open() {
			try {
				await ds.Api.setupDismiss( false );
				this.show( await ds.Api.setup() );
			} catch ( error ) {
				this.show( null );
				this.say( error.message || 'Could not read the setup state.', true );
			}
		}

		show( state ) {
			this.el.hidden = false;
			this.say( '' );

			if ( state ) {
				if ( ! this.name.value ) {
					this.name.value = state.name || '';
				}
				this.paint( state );
			}
		}

		paint( state ) {
			const done = { design: state.design, git: state.git, pushed: state.pushed };
			const next = [ 'design', 'git', 'pushed' ].find( ( key ) => ! done[ key ] );

			this.el.querySelectorAll( '.ds-setup__step' ).forEach( ( li ) => {
				const key = li.dataset.step;

				li.classList.toggle( 'is-done', done[ key ] );
				li.classList.toggle( 'is-next', key === next );
				li.querySelector( '.ds-setup__action' ).hidden = done[ key ] || key !== next;
				li.querySelector( '.ds-setup__done' ).textContent = done[ key ] ? ( key === 'git' && state.repo ? 'github.com/' + state.repo : 'Done' ) : '';
			} );

			this.el.querySelector( '[data-close]' ).hidden = ! state.done;
			this.el.querySelector( '[data-later]' ).hidden = state.done;

			if ( state.done ) {
				this.say( 'This site is set up. Next: connect Hostinger to github.com/' + state.repo + ' (Settings > Deploy shows how).' );
			}
		}

		async run( what ) {
			if ( this.busy ) {
				return;
			}

			const calls = {
				design: [ 'Saving the design and building the stylesheet…', () => ds.Api.setupDesign() ],
				github: [ 'Creating the repository on GitHub…', () => ds.Api.setupGithub( this.name.value.trim() ) ],
				push: [ 'Pushing to GitHub. The first push can take a minute with images…', () => ds.Api.setupPush() ],
			};

			this.busy = true;
			this.el.classList.add( 'is-busy' );
			this.say( calls[ what ][ 0 ] );

			try {
				const state = await calls[ what ][ 1 ]();

				this.say( '' );
				this.paint( state );

				if ( what === 'design' && this.hooks.designSaved ) {
					this.hooks.designSaved();
				}
			} catch ( error ) {
				this.say( error.message || 'That step did not finish.', true );
			} finally {
				this.busy = false;
				this.el.classList.remove( 'is-busy' );
			}
		}

		async later() {
			this.close();

			try {
				await ds.Api.setupDismiss( true );
			} catch ( error ) {
				// It shows again next time; nothing lost.
			}
		}

		close() {
			this.el.hidden = true;
		}

		say( message, isError = false ) {
			this.status.textContent = message;
			this.status.classList.toggle( 'is-error', isError );
		}
	}

	ds.SiteSetup = SiteSetup;
} )( window.DeskStudio );
