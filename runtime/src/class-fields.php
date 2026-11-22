<?php
/**
 * Registers custom fields (post meta) from schema/fields/*.json (written by Studio's Content hub).
 *
 * Fields are used inside Gutenberg with Block Bindings: a heading, paragraph, image or button is
 * connected to a field and its value is typed in the block. For that each field is registered with
 * show_in_rest, a label (shown in the bindings list) and a description (the help text).
 *
 * Field types: text, textarea, number, url, email, image (stored as a URL), select, toggle, date.
 * Each value is cleaned by its type on save (and cut to maxLength, kept inside min/max, one of the
 * choices). Older files with "type": "string" count as text.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Fields {

	private $loader;

	public function __construct( Desk_Schema_Loader $loader ) {
		$this->loader = $loader;
	}

	public function register() {
		foreach ( $this->loader->load( 'fields' ) as $group ) {
			if ( empty( $group['post_type'] ) ) {
				continue;
			}

			foreach ( $group['fields'] ?? array() as $field ) {
				if ( empty( $field['key'] ) ) {
					continue;
				}

				$type = $this->type( $field );

				register_post_meta(
					$group['post_type'],
					$field['key'],
					array(
						'type'              => $this->meta_type( $type ),
						'label'             => (string) ( $field['label'] ?? $field['key'] ),
						'description'       => (string) ( $field['help'] ?? '' ),
						'single'            => true,
						'show_in_rest'      => true,
						'default'           => $this->clean( $field, $field['default'] ?? '' ),
						'sanitize_callback' => fn( $value ) => $this->clean( $field, $value ),
						'auth_callback'     => static function () {
							return current_user_can( 'edit_posts' );
						},
					)
				);
			}
		}
	}

	private function type( array $field ) {
		$type = (string) ( $field['type'] ?? 'text' );

		return in_array( $type, array( 'text', 'textarea', 'number', 'url', 'email', 'image', 'select', 'toggle', 'date' ), true ) ? $type : 'text';
	}

	private function meta_type( $type ) {
		if ( 'number' === $type ) {
			return 'number';
		}

		return 'toggle' === $type ? 'boolean' : 'string';
	}

	/** A value made safe for its field type. */
	public function clean( array $field, $value ) {
		$type = $this->type( $field );
		$max  = (int) ( $field['maxLength'] ?? 0 );

		switch ( $type ) {
			case 'number':
				if ( '' === $value || null === $value || ! is_numeric( $value ) ) {
					return 0;
				}

				$number = (float) $value;

				if ( isset( $field['min'] ) && is_numeric( $field['min'] ) ) {
					$number = max( $number, (float) $field['min'] );
				}

				if ( isset( $field['max'] ) && is_numeric( $field['max'] ) ) {
					$number = min( $number, (float) $field['max'] );
				}

				return $number;

			case 'toggle':
				return (bool) $value && 'false' !== $value;

			case 'url':
			case 'image':
				return esc_url_raw( (string) $value );

			case 'email':
				return sanitize_email( (string) $value );

			case 'select':
				$choices = array_map( 'strval', (array) ( $field['choices'] ?? array() ) );
				return in_array( (string) $value, $choices, true ) ? (string) $value : '';

			case 'date':
				return preg_match( '/^\d{4}-\d{2}-\d{2}$/', (string) $value ) ? (string) $value : '';

			case 'textarea':
				$text = sanitize_textarea_field( (string) $value );
				break;

			default:
				$text = sanitize_text_field( (string) $value );
		}

		return $max > 0 ? mb_substr( $text, 0, $max ) : $text;
	}
}
