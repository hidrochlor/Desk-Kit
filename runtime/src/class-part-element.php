<?php
/**
 * A part's own element is drawn by the template, not by the part file:
 *
 *   <!-- wp:template-part {"slug":"services","tagName":"section","className":"services","anchor":"services"} /-->
 *   -> <section class="services" id="services"> ...the part file's blocks... </section>
 *
 * WordPress always wraps a template part in an element (a plain <div> when no tagName is given).
 * Letting that wrapper be the section removes the extra <div> around every section. WordPress
 * prints tagName and className itself; this adds what the template part block cannot carry:
 * - anchor    -> id (a jump target for links such as #contact; never used for styling)
 * - ariaLabel -> aria-label
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Part_Element {

	public function register() {
		add_filter( 'render_block_core/template-part', array( $this, 'element' ), 10, 2 );
	}

	public function element( $html, $block ) {
		$attrs = isset( $block['attrs'] ) && is_array( $block['attrs'] ) ? $block['attrs'] : array();
		$id    = isset( $attrs['anchor'] ) ? sanitize_html_class( (string) $attrs['anchor'] ) : '';
		$label = isset( $attrs['ariaLabel'] ) ? trim( (string) $attrs['ariaLabel'] ) : '';

		if ( ( '' === $id && '' === $label ) || '' === trim( (string) $html ) ) {
			return $html;
		}

		$tags = new WP_HTML_Tag_Processor( $html );

		if ( ! $tags->next_tag() ) {
			return $html;
		}

		if ( '' !== $id ) {
			$tags->set_attribute( 'id', $id );
		}

		if ( '' !== $label ) {
			$tags->set_attribute( 'aria-label', $label );
		}

		return $tags->get_updated_html();
	}
}
