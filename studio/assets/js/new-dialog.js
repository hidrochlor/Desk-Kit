( function ( ds ) {
	'use strict';

	// A centered "type a name" dialog that opens when a + button is pressed.
	// create( value ) returns a promise; if it throws, the message is shown under the input.
	// hint( value ) returns the grey line under the input (e.g. which files will be made).
	// value: text already in the box (renaming); submit: the button's label (default Create).
	class NewDialog {
		static CLOSE_ICON = '<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

		constructor( button, { title, label, placeholder, hint, create, value = '', submit = 'Create' } ) {
			this.title = title;
			this.label = label;
			this.placeholder = placeholder;
			this.hint = hint || ( () => '' );
			this.create = create;
			this.value = value;
			this.submitLabel = submit;
			this.button = button;
			this.modal = null;

			button.addEventListener( 'click', () => this.show() );
		}

		show() {
			// Found now, not in the constructor: the button may not have been on the page yet,
			// and a dialog outside Studio would open behind it.
			this.root = this.button.closest( '.ds' ) || document.querySelector( '#desk-studio' ) || document.body;

			if ( this.modal ) {
				this.input.focus();
				return;
			}

			const modal = document.createElement( 'div' );

			modal.className = 'ds-modal';
			modal.innerHTML =
				'<form class="ds-modal__box ds-modal__box--small" role="dialog" aria-modal="true">' +
					'<header class="ds-modal__head"><span></span>' +
						'<button type="button" class="ds-iconbtn" data-close title="Close">' + NewDialog.CLOSE_ICON + '</button>' +
					'</header>' +
					'<label class="ds-newdialog">' +
						'<span class="ds-newdialog__label"></span>' +
						'<input type="text" spellcheck="false" autocomplete="off">' +
						'<span class="ds-newdialog__msg"></span>' +
					'</label>' +
					'<footer class="ds-modal__foot">' +
						'<button type="button" class="ds-btn" data-close>Cancel</button>' +
						'<button type="submit" class="ds-btn ds-btn--primary">Create</button>' +
					'</footer>' +
				'</form>';

			const form = modal.querySelector( 'form' );
			const message = modal.querySelector( '.ds-newdialog__msg' );
			const submit = form.querySelector( '[type="submit"]' );

			this.input = form.querySelector( 'input' );
			form.setAttribute( 'aria-label', this.title );
			modal.querySelector( '.ds-modal__head span' ).textContent = this.title;
			modal.querySelector( '.ds-newdialog__label' ).textContent = this.label;
			this.input.placeholder = this.placeholder;
			this.input.value = this.value;
			submit.textContent = this.submitLabel;

			const showHint = () => {
				message.classList.remove( 'is-error' );
				message.textContent = this.hint( this.input.value.trim() || this.placeholder );
			};

			const close = () => {
				document.removeEventListener( 'keydown', onKey, true );
				modal.remove();
				this.modal = null;
			};

			const onKey = ( event ) => {
				if ( event.key === 'Escape' ) {
					event.stopPropagation();
					close();
				}
			};

			form.addEventListener( 'submit', async ( event ) => {
				event.preventDefault();

				const value = this.input.value.trim();

				if ( ! value ) {
					this.input.focus();
					return;
				}

				submit.disabled = true;

				try {
					await this.create( value );
					close();
				} catch ( error ) {
					message.textContent = error.message || 'Could not create it.';
					message.classList.add( 'is-error' );
					submit.disabled = false;
					this.input.focus();
				}
			} );

			this.input.addEventListener( 'input', showHint );
			modal.querySelectorAll( '[data-close]' ).forEach( ( b ) => b.addEventListener( 'click', close ) );
			modal.addEventListener( 'pointerdown', ( event ) => {
				if ( event.target === modal ) {
					close();
				}
			} );
			document.addEventListener( 'keydown', onKey, true );

			showHint();
			this.root.append( modal );
			this.modal = modal;
			this.input.focus();
			this.input.select();
		}
	}

	ds.NewDialog = NewDialog;
} )( window.DeskStudio );
