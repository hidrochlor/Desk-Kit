<?php
/**
 * The canvas shows a chosen template: ?desk-preview=1&desk-template=single-cars renders
 * templates/single-cars.html, even when WordPress would pick another one for that address
 * (a type with no posts yet, an archive that is switched off, a page not made yet).
 * It does what WordPress itself does for a block template (template-canvas.php with the
 * template's markup). Studio only runs locally and only for administrators.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Preview {

	public function register() {
		add_filter( 'template_include', array( $this, 'force_template' ), 1000 );
	}

	public function force_template( $template ) {
		$slug      = isset( $_GET['desk-template'] ) ? sanitize_key( wp_unslash( $_GET['desk-template'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
		$component = isset( $_GET['desk-component'] ) ? sanitize_key( wp_unslash( $_GET['desk-component'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification

		if ( ! current_user_can( 'manage_options' ) ) {
			return $template;
		}

		if ( '' !== $component ) {
			return $this->component( $component, $template );
		}

		if ( '' === $slug ) {
			return $template;
		}

		$file = WP_CONTENT_DIR . '/' . Desk_Studio_Templates::DIR . '/' . $slug . '.html';

		if ( ! ( new Desk_Studio_Templates() )->is_valid_slug( $slug ) || ! is_file( $file ) ) {
			return $template;
		}

		global $_wp_current_template_content, $_wp_current_template_id;

		// Unsaved changes in Studio win over the file (live preview).
		$draft = ( new Desk_Studio_Drafts() )->markup( 'wp_template', $slug );

		$_wp_current_template_content = null !== $draft ? $draft : (string) file_get_contents( $file );
		$_wp_current_template_id      = get_stylesheet() . '//' . $slug;

		return ABSPATH . WPINC . '/template-canvas.php';
	}

	/**
	 * ?desk-component=car-card: a page holding only that component, drawn with its default
	 * values (Components panel > edit). Its outer element is the first child of .wp-site-blocks,
	 * so Structure rows match the canvas the same way as on a page.
	 */
	private function component( $name, $template ) {
		if ( ! ( new Desk_Studio_Library() )->exists( $name ) ) {
			return $template;
		}

		global $_wp_current_template_content, $_wp_current_template_id;

		$_wp_current_template_content = '<!-- wp:desk/component ' . wp_json_encode( array( 'name' => $name ) ) . ' /-->';
		$_wp_current_template_id      = get_stylesheet() . '//desk-component-' . $name;

		// Some room around it, so a card does not touch the canvas edges.
		add_action(
			'wp_head',
			static function () {
				echo '<style id="desk-component-stage">body{padding:40px 24px}</style>';
			}
		);

		return ABSPATH . WPINC . '/template-canvas.php';
	}
}
