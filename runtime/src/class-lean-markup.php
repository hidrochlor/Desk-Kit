<?php
/**
 * Lean page output: removes WordPress's own wp-block-* classes from the outer element of the
 * simple blocks, so the page carries only your BEM classes. <p class="hero__text"> instead of
 * <p class="wp-block-paragraph hero__text">.
 *
 * Only blocks whose classes WordPress's CSS barely uses are touched. Blocks that need theirs
 * (navigation, buttons, image, quote, columns, query...) keep them. Layout classes (is-layout-*)
 * and colour/size classes (has-*) always stay. The one core rule that mattered for groups
 * (box-sizing: border-box) is given back below, with zero specificity, so your SCSS still wins.
 *
 * Always on. It changes the HTML WordPress sends, not the files: the parts and templates keep
 * WordPress's block format (the Site Editor checks blocks against it).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Lean_Markup {

	/** Block name => its own classes to remove from its outer element. A trailing * = prefix. */
	const STRIP = array(
		'core/paragraph'     => array( 'wp-block-paragraph' ),
		'core/heading'       => array( 'wp-block-heading' ),
		'core/group'         => array( 'wp-block-group', 'wp-block-group-is-layout-*' ),
		'core/template-part' => array( 'wp-block-template-part' ),
		'core/query'         => array( 'wp-block-query', 'wp-block-query-is-layout-*' ),
		// wp-block-post-template stays: WordPress resets the list (no bullets, no padding) through it.
		'core/post-template' => array( 'wp-block-post-template-is-layout-*' ),
	);

	public function register() {
		// Each block's own filter, late: WordPress adds some classes there (since 7.0 the
		// paragraph gets wp-block-paragraph in render_block_core/paragraph), after render_block.
		foreach ( array_keys( self::STRIP ) as $name ) {
			add_filter( 'render_block_' . $name, array( $this, 'strip' ), 999, 2 );
		}

		add_action( 'wp_enqueue_scripts', array( $this, 'styles' ) );
	}

	public function strip( $html, $block ) {
		$name = isset( $block['blockName'] ) ? (string) $block['blockName'] : '';

		if ( ! isset( self::STRIP[ $name ] ) || '' === trim( (string) $html ) ) {
			return $html;
		}

		$tags = new WP_HTML_Tag_Processor( $html );

		if ( ! $tags->next_tag() ) {
			return $html;
		}

		// A heading with a background colour keeps its class: WordPress pads it through that class.
		if ( 'core/heading' === $name && $tags->has_class( 'has-background' ) ) {
			return $html;
		}

		foreach ( $this->matches( $tags, self::STRIP[ $name ] ) as $class ) {
			$tags->remove_class( $class );
		}

		if ( 'core/post-template' === $name ) {
			$this->strip_items( $tags );

			// Removing the class leaves "<li >": tidy it to "<li>".
			return str_replace( '<li >', '<li>', $tags->get_updated_html() );
		}

		return $tags->get_updated_html();
	}

	/**
	 * A query loop's items: <li class="wp-block-post post-22 cars type-cars status-publish hentry">.
	 * Every one of those classes is WordPress's (an item cannot have a class of yours), and no CSS
	 * uses them. The items become plain <li>.
	 */
	private function strip_items( WP_HTML_Tag_Processor $tags ) {
		while ( $tags->next_tag( 'li' ) ) {
			if ( ! $tags->has_class( 'wp-block-post' ) ) {
				continue;
			}

			$tags->remove_attribute( 'class' );
		}
	}

	/**
	 * The classes on the current tag that one of the patterns names.
	 */
	private function matches( WP_HTML_Tag_Processor $tags, array $patterns ) {
		$found = array();

		foreach ( $tags->class_list() as $class ) {
			foreach ( $patterns as $pattern ) {
				$prefix = rtrim( $pattern, '*' );

				if ( $class === $pattern || ( $prefix !== $pattern && 0 === strpos( $class, $prefix ) ) ) {
					$found[] = $class;
					break;
				}
			}
		}

		return $found;
	}

	/**
	 * WordPress gave .wp-block-group box-sizing: border-box. Every group still has an is-layout-*
	 * class, so that is where it goes back. :where() = no specificity: any rule of yours wins.
	 */
	public function styles() {
		wp_register_style( 'desk-lean', false, array(), DESK_RUNTIME_VERSION );
		wp_enqueue_style( 'desk-lean' );
		// (content-visibility: auto on later sections was tried, 21 Nov 2026: layout is 2-3 ms for the
		// whole home page, so it saved nothing and made the first paint ~25 ms slower. Left out.)
		wp_add_inline_style( 'desk-lean', ':where(.is-layout-flow,.is-layout-constrained,.is-layout-flex,.is-layout-grid){box-sizing:border-box}' );
	}
}
