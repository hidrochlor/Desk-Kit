( function ( ds ) {
	'use strict';

	// Studio's "working" sign: five dots, small-big-small (Victor's 1-2-3-2-1 shape, drawn at
	// 2-3-4-3-2 px so the smallest still shows), fading in and out one after another like a wave.
	// No text. Used where something runs for a moment: uploads, renames, deploy steps.
	ds.Dots = {
		make() {
			const dots = document.createElement( 'span' );

			dots.className = 'ds-dots';
			dots.setAttribute( 'aria-hidden', 'true' );

			for ( let i = 0; i < 5; i++ ) {
				dots.append( document.createElement( 'i' ) );
			}

			return dots;
		},
	};
} )( window.DeskStudio );
