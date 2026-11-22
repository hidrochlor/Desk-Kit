<?php
/**
 * Registers post types from schema/post-types/*.json.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Post_Types {

	const OPTION = 'desk_runtime_rewrite_hash';

	private $loader;

	public function __construct( Desk_Schema_Loader $loader ) {
		$this->loader = $loader;
	}

	public function register() {
		$defs = $this->loader->load( 'post-types' );

		foreach ( $defs as $def ) {
			if ( empty( $def['slug'] ) ) {
				continue;
			}

			$plural   = $def['plural'] ?? $def['slug'];
			$singular = $def['singular'] ?? $def['slug'];

			// custom-fields: WordPress only exposes fields to Gutenberg (Block Bindings) with it.
			$supports = array_values( array_unique( array_merge( (array) ( $def['supports'] ?? array( 'title', 'editor' ) ), array( 'custom-fields' ) ) ) );

			register_post_type(
				$def['slug'],
				array(
					'labels'       => array(
						'name'          => $plural,
						'singular_name' => $singular,
						'add_new_item'  => 'Add new ' . $singular,
					),
					'public'       => true,
					'show_in_rest' => true,
					'has_archive'  => (bool) ( $def['has_archive'] ?? false ),
					'menu_icon'    => $def['icon'] ?? 'dashicons-admin-post',
					'supports'     => $supports,
					'rewrite'      => array( 'slug' => $def['slug'] ),
				)
			);
		}

		$this->maybe_flush( $defs );
	}

	/**
	 * Addresses (/cars/, /cars/x/) only work once WordPress rebuilds its rewrite rules.
	 * Rebuild them once whenever the set of slugs or archives changes, not on every request.
	 */
	private function maybe_flush( array $defs ) {
		$set = array();
		foreach ( $defs as $def ) {
			if ( ! empty( $def['slug'] ) ) {
				$set[ $def['slug'] ] = (bool) ( $def['has_archive'] ?? false );
			}
		}
		ksort( $set );
		$hash = md5( wp_json_encode( $set ) );

		if ( get_option( self::OPTION ) !== $hash ) {
			update_option( self::OPTION, $hash, true );
			add_action( 'wp_loaded', 'flush_rewrite_rules' );
		}
	}
}
