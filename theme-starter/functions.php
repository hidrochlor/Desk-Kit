<?php
/**
 * Desk theme: loads the CSS and JS that Desk Studio builds.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'wp_enqueue_scripts', function () {
	$dir = get_stylesheet_directory();
	$uri = get_stylesheet_directory_uri();

	$css = $dir . '/assets/css/main.css';
	if ( is_file( $css ) ) {
		wp_enqueue_style( 'desk-main', $uri . '/assets/css/main.css', array(), filemtime( $css ) );
	}
} );

/**
 * True when a script file holds code, not only comments and blank lines. New parts start with a
 * placeholder ("// hero"); loading those would cost a request each for nothing.
 */
function desk_theme_has_code( $file ) {
	static $seen = array();

	if ( ! isset( $seen[ $file ] ) ) {
		$code          = is_file( $file ) ? (string) file_get_contents( $file ) : '';
		$code          = preg_replace( '#/\*.*?\*/#s', '', $code );
		$code          = preg_replace( '#^\s*//.*$#m', '', $code );
		$seen[ $file ] = '' !== trim( $code );
	}

	return $seen[ $file ];
}

// A part's script (assets/js/components/{slug}.js) loads only on pages that show that part, and
// only when it holds code: it is added when the part is drawn. Scripts print in the footer, deferred.
add_filter( 'render_block_core/template-part', function ( $html, $block ) {
	$slug = sanitize_key( (string) ( $block['attrs']['slug'] ?? '' ) );
	$file = get_stylesheet_directory() . '/assets/js/components/' . $slug . '.js';

	if ( '' !== $slug && '' !== trim( $html ) && desk_theme_has_code( $file ) ) {
		wp_enqueue_script(
			'desk-' . $slug,
			get_stylesheet_directory_uri() . '/assets/js/components/' . $slug . '.js',
			array(),
			filemtime( $file ),
			array( 'in_footer' => true, 'strategy' => 'defer' )
		);
	}

	return $html;
}, 10, 2 );

add_action( 'after_setup_theme', function () {
	add_theme_support( 'editor-styles' );

	$css = get_stylesheet_directory() . '/assets/css/main.css';
	if ( is_file( $css ) ) {
		add_editor_style( 'assets/css/main.css' );
	}
} );

// A paragraph with the class is-number shows its number with thousands separators
// (46990 -> 46,990). Used on values bound to number fields, e.g. a car's price.
add_filter( 'render_block_core/paragraph', function ( $html, $block ) {
	if ( ! preg_match( '/(^|\s)is-number(\s|$)/', (string) ( $block['attrs']['className'] ?? '' ) ) ) {
		return $html;
	}

	return preg_replace_callback(
		'/>(\s*)(-?\d{4,}(?:\.\d+)?)(\s*)</',
		static fn( $m ) => '>' . $m[1] . number_format_i18n( (float) $m[2], str_contains( $m[2], '.' ) ? 2 : 0 ) . $m[3] . '<',
		$html
	);
}, 10, 2 );
