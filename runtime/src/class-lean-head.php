<?php
/**
 * A lean, fast page head. WordPress adds a few things to every page that this site does not use:
 *
 * - Emoji: a detection script, its settings and its styles, to swap emoji for images on very
 *   old browsers. Every current browser draws emoji itself.
 * - Head links nobody reads: the WordPress version (generator; also tells attackers the version),
 *   the RSD link (for old blog editors) and the shortlink.
 *
 * And one thing that makes the site feel instant: WordPress already prepares the next page when a
 * visitor is about to click a link (speculative loading, "prefetch" when the link is pressed).
 * Here it prerenders it while the pointer rests on the link, so the click shows it at once.
 * Logged-in users keep WordPress's own setting (it is off for them).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Lean_Head {

	public function register() {
		remove_action( 'wp_head', 'print_emoji_detection_script', 7 );
		remove_action( 'wp_enqueue_scripts', 'wp_enqueue_emoji_styles' );
		remove_action( 'wp_print_styles', 'print_emoji_styles' );
		remove_action( 'embed_head', 'print_emoji_detection_script' );
		remove_action( 'enqueue_embed_scripts', 'wp_enqueue_emoji_styles' );
		add_filter( 'emoji_svg_url', '__return_false' );

		remove_action( 'wp_head', 'wp_generator' );
		remove_action( 'wp_head', 'rsd_link' );
		remove_action( 'wp_head', 'wp_shortlink_wp_head' );

		add_filter( 'wp_speculation_rules_configuration', array( $this, 'prerender' ) );
	}

	/**
	 * null = WordPress switched it off (e.g. for a logged-in user): leave it off.
	 */
	public function prerender( $config ) {
		if ( ! is_array( $config ) ) {
			return $config;
		}

		return array(
			'mode'      => 'prerender',
			'eagerness' => 'moderate',
		);
	}
}
