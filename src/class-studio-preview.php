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
		$slug = isset( $_GET['desk-template'] ) ? sanitize_key( wp_unslash( $_GET['desk-template'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification

		if ( '' === $slug || ! current_user_can( 'manage_options' ) ) {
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
}
