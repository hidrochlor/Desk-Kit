// header: toggles .is-scrolled on the sticky header once the page scrolls.
( function () {
	var header = document.querySelector( '.site-header' );
	if ( ! header ) {
		return;
	}

	var ticking = false;

	function update() {
		header.classList.toggle( 'is-scrolled', window.scrollY > 8 );
		ticking = false;
	}

	window.addEventListener( 'scroll', function () {
		if ( ! ticking ) {
			window.requestAnimationFrame( update );
			ticking = true;
		}
	}, { passive: true } );

	update();
} )();
