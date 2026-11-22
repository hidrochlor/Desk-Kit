<?php
/**
 * Menus show only the links written into them (in the theme's header/footer files).
 *
 * A Navigation block with no links of its own makes WordPress fall back to a menu stored in the
 * database, and when there is none it creates one listing EVERY published page. Pages then show up
 * in the menu without being added (and differently on each site, since the database does not
 * deploy). This switches that fallback off: an empty Navigation block stays empty.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Navigation {

	public function register() {
		add_filter( 'block_core_navigation_render_fallback', '__return_empty_array' );
	}
}
