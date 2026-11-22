<?php
/**
 * The fields of a content type, as a box under the post in Gutenberg ("Car details").
 *
 * Each field shows its label, help text, a required star and an input made for its type, laid
 * out in a grid (widths from Studio's Content hub, else one picked by type). The box is drawn by
 * assets/field-box.js inside WordPress's meta box area. It edits the post's meta in Gutenberg's
 * own store, so values save with the post (no separate form), Undo covers them, and blocks bound
 * to a field (Block Bindings) update as you type.
 *
 * WordPress's plain "Custom Fields" table is removed for these post types: it would list the
 * same values a second time, as raw keys.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Field_Box {

	const WIDTHS = array( 'full', 'half', 'third', 'quarter' );

	private $loader;

	public function __construct( Desk_Schema_Loader $loader ) {
		$this->loader = $loader;
	}

	public function register() {
		add_action( 'add_meta_boxes', array( $this, 'add_box' ), 20, 1 );
		add_action( 'enqueue_block_editor_assets', array( $this, 'assets' ) );
	}

	/** post type => its fields, for post types that have any. */
	private function groups() {
		$out = array();

		foreach ( $this->loader->load( 'fields' ) as $group ) {
			if ( ! empty( $group['post_type'] ) && ! empty( $group['fields'] ) ) {
				$out[ $group['post_type'] ] = array_values( array_filter( $group['fields'], fn( $f ) => ! empty( $f['key'] ) ) );
			}
		}

		return $out;
	}

	public function add_box( $post_type ) {
		$groups = $this->groups();

		if ( empty( $groups[ $post_type ] ) ) {
			return;
		}

		$object = get_post_type_object( $post_type );
		$title  = $object ? $object->labels->singular_name . ' details' : 'Details';

		remove_meta_box( 'postcustom', $post_type, 'normal' );
		add_meta_box( 'desk-fields', $title, array( $this, 'render' ), $post_type, 'normal', 'high', array( '__back_compat_meta_box' => false ) );
	}

	// The script draws the fields here. No form inputs: values go through Gutenberg's store.
	public function render() {
		echo '<div class="desk-fields" id="desk-fields-root"><p class="desk-fields__loading">Loading fields…</p></div>';
	}

	public function assets() {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		$groups = $this->groups();

		if ( ! $screen || empty( $groups[ $screen->post_type ] ) ) {
			return;
		}

		$url = plugins_url( 'assets/', DESK_RUNTIME_DIR . 'desk-runtime.php' );

		wp_enqueue_style( 'desk-field-box', $url . 'field-box.css', array( 'wp-components' ), DESK_RUNTIME_VERSION );
		wp_enqueue_script( 'desk-field-box', $url . 'field-box.js', array( 'wp-element', 'wp-components', 'wp-data', 'wp-core-data', 'wp-block-editor', 'wp-dom-ready' ), DESK_RUNTIME_VERSION, true );
		wp_add_inline_script( 'desk-field-box', 'window.deskFieldBox = ' . wp_json_encode( array_map( array( $this, 'for_script' ), $groups[ $screen->post_type ] ) ) . ';', 'before' );
	}

	/** What the script needs of a field. */
	private function for_script( $field ) {
		$width = (string) ( $field['width'] ?? '' );

		return array(
			'key'       => (string) $field['key'],
			'label'     => (string) ( $field['label'] ?? $field['key'] ),
			'type'      => (string) ( $field['type'] ?? 'text' ),
			'help'      => (string) ( $field['help'] ?? '' ),
			'required'  => ! empty( $field['required'] ),
			'maxLength' => (int) ( $field['maxLength'] ?? 0 ),
			'min'       => isset( $field['min'] ) && is_numeric( $field['min'] ) ? (float) $field['min'] : null,
			'max'       => isset( $field['max'] ) && is_numeric( $field['max'] ) ? (float) $field['max'] : null,
			'choices'   => array_values( array_map( 'strval', (array) ( $field['choices'] ?? array() ) ) ),
			'width'     => in_array( $width, self::WIDTHS, true ) ? $width : '',
		);
	}
}
