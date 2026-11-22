<?php
/**
 * Plugin Name: Desk Runtime
 * Version: 0.15.0
 *
 * Reads the JSON files in schema/ and registers post types and fields; in Gutenberg the fields
 * show as a box under the post ("Car details"), one input per field type.
 * Makes a page exist for every page-{slug}.html template in the theme (About, Contact, ...).
 * Components built in Desk Studio (the Component block, its properties, loops over posts).
 * Lean page output: no wp-block-* classes on paragraphs, headings, groups and part wrappers;
 * a lean head (no emoji code or unused links) and prerendering of the next page on hover.
 * Images as WebP (smaller sizes and a full-size copy); image addresses that survive a deploy.
 * Safe SVG uploads when switched on in settings.json (Studio > Settings > Site).
 * Content from Studio: after each deploy, the pages, posts, items and Media Library entries in
 * wp-content/desk-content/ are read in (Studio's own posts only; nothing here is deleted).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'DESK_RUNTIME_DIR', __DIR__ . '/' );
define( 'DESK_RUNTIME_VERSION', '0.15.0' );

require_once DESK_RUNTIME_DIR . 'src/class-schema-loader.php';
require_once DESK_RUNTIME_DIR . 'src/class-post-types.php';
require_once DESK_RUNTIME_DIR . 'src/class-fields.php';
require_once DESK_RUNTIME_DIR . 'src/class-settings.php';
require_once DESK_RUNTIME_DIR . 'src/class-pages.php';
require_once DESK_RUNTIME_DIR . 'src/class-navigation.php';

// Menus show only their own links, never an automatic list of all pages.
( new Desk_Navigation() )->register();

add_action(
	'init',
	static function () {
		$loader = new Desk_Schema_Loader( DESK_RUNTIME_DIR . 'schema/' );
		( new Desk_Post_Types( $loader ) )->register();
		( new Desk_Fields( $loader ) )->register();
	}
);

// The fields of a content type as a box under the post in Gutenberg (admin only).
if ( is_admin() ) {
	require_once DESK_RUNTIME_DIR . 'src/class-field-box.php';
	( new Desk_Field_Box( new Desk_Schema_Loader( DESK_RUNTIME_DIR . 'schema/' ) ) )->register();
}

// Every page-{slug}.html template in the theme has its page; only runs when those templates changed.
add_action(
	'init',
	static function () {
		( new Desk_Pages() )->maybe_sync();
	},
	20
);

// Components built in Studio (theme components/ folder): the Component block and its properties.
require_once DESK_RUNTIME_DIR . 'src/class-components.php';
$GLOBALS['desk_components'] = new Desk_Components();
$GLOBALS['desk_components']->register();

// Files a deploy no longer has (Hostinger copies but never deletes): removed once per deploy.
require_once DESK_RUNTIME_DIR . 'src/class-deploy-cleanup.php';
( new Desk_Deploy_Cleanup() )->register();

// Content deployed from Studio (wp-content/desk-content/): read in once after each deploy.
require_once DESK_RUNTIME_DIR . 'src/class-content-import.php';
( new Desk_Content_Import( new Desk_Schema_Loader( DESK_RUNTIME_DIR . 'schema/' ) ) )->register();

// Images as WebP: smaller sizes and a full-size copy; pages use them; older uploads converted.
require_once DESK_RUNTIME_DIR . 'src/class-images.php';
( new Desk_Images() )->register();

// Images in theme files keep working after a deploy: this server's uploads address and sizes.
require_once DESK_RUNTIME_DIR . 'src/class-image-addresses.php';
( new Desk_Image_Addresses() )->register();

// A lean head: no emoji code or unused links; the next page prerenders on hover.
require_once DESK_RUNTIME_DIR . 'src/class-lean-head.php';
( new Desk_Lean_Head() )->register();

// A part's element is drawn by the template (tagName, className): its anchor (id) and aria-label.
require_once DESK_RUNTIME_DIR . 'src/class-part-element.php';
( new Desk_Part_Element() )->register();

// Lean page output: the page carries your classes, not WordPress's wp-block-* ones.
require_once DESK_RUNTIME_DIR . 'src/class-lean-markup.php';
( new Desk_Lean_Markup() )->register();

// Safe SVG uploads (admins only, every file cleaned).
if ( ( new Desk_Settings( DESK_RUNTIME_DIR . 'settings.json' ) )->on( 'svgUploads' ) ) {
	require_once DESK_RUNTIME_DIR . 'src/class-svg-sanitizer.php';
	require_once DESK_RUNTIME_DIR . 'src/class-svg.php';

	( new Desk_Svg( new Desk_Svg_Sanitizer() ) )->register();
}
