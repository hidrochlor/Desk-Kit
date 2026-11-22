( function ( ds ) {
	'use strict';

	// A short notice at the right, just above the canvas bar's reload / save / deploy icons
	// ("Saved"), gone after a moment. One at a time: a new one replaces the one on show.
	// kind: ok | warn | bad.
	ds.Toast = {
		el: null,
		timer: null,

		// title: shown on hover (e.g. the files saved).
		show( text, kind = 'ok', ms = 2400, title = '' ) {
			const root = document.getElementById( 'desk-studio' ) || document.body;

			if ( ! this.el ) {
				this.el = document.createElement( 'div' );
				this.el.className = 'ds-toast';
				this.el.setAttribute( 'role', 'status' );
				this.el.setAttribute( 'aria-live', 'polite' );
				root.append( this.el );
			}

			const mark = document.createElement( 'span' );

			mark.className = 'ds-toast__mark';
			mark.innerHTML = kind === 'ok' ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : '!';
			this.el.replaceChildren( mark, document.createTextNode( text ) );
			this.el.className = 'ds-toast is-' + kind;
			this.el.title = title;
			this.place();

			// Restart the slide-in when one replaces another.
			void this.el.offsetWidth;
			this.el.classList.add( 'is-on' );

			clearTimeout( this.timer );
			this.timer = setTimeout( () => this.el.classList.remove( 'is-on' ), kind === 'ok' ? ms : ms * 2.5 );
		},

		// Right edge on the canvas bar's last icon, a little above the bar (panels can be resized,
		// so it is measured each time).
		place() {
			const end = document.querySelector( '.ds-canvasbar__end' );

			if ( ! end ) {
				return;
			}

			const box = end.getBoundingClientRect();

			this.el.style.right = Math.max( 8, window.innerWidth - box.right ) + 'px';
			this.el.style.bottom = Math.max( 8, window.innerHeight - box.top + 110 ) + 'px';
		},
	};
} )( window.DeskStudio );
