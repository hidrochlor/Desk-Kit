<?php
/**
 * Live preview of unsaved work. Studio sends the text of every part, template and part script
 * that has unsaved changes; the canvas page (?desk-preview=1) is then drawn with that text in
 * place of the file on disk. Nothing in the theme is written: the files change only on Ctrl+S.
 *
 * The drafts are kept per user for an hour (a transient). Saving a file drops its draft.
 * Only Studio's canvas sees them: the request must carry desk-preview and come from an administrator.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Drafts {

	const KEY       = 'desk_studio_drafts_';
	const LIFETIME  = HOUR_IN_SECONDS;
	const MAX_BYTES = 2097152;
	const THEME     = 'themes/desk-theme/';

	/**
	 * Hooks for the canvas page only. A normal visit never gets here.
	 */
	public function register() {
		if ( ! isset( $_GET['desk-preview'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification
			return;
		}

		add_filter( 'get_block_templates', array( $this, 'swap_templates' ), 20 );
		add_filter( 'get_block_template', array( $this, 'swap_template' ), 20 );
		add_filter( 'get_block_file_template', array( $this, 'swap_template' ), 20 );
		add_filter( 'render_block_core/template-part', array( $this, 'swap_script' ), 20, 2 );
		add_filter( 'render_block_desk/component', array( $this, 'swap_script' ), 20, 2 );
		add_filter( 'desk_component_markup', array( $this, 'swap_component' ), 10, 2 );
	}

	/**
	 * A component with unsaved changes (Runtime's Desk_Components reads its markup through this).
	 */
	public function swap_component( $markup, $name ) {
		if ( ! $this->active() ) {
			return $markup;
		}

		$drafts = $this->all();
		$path   = self::THEME . 'components/' . $name . '.html';

		return isset( $drafts[ $path ] ) ? $drafts[ $path ] : $markup;
	}

	/**
	 * Replaces the stored drafts with this set (an empty set clears them).
	 *
	 * @param array $files { 'themes/desk-theme/parts/x.html' => text }
	 * @return int how many drafts were kept
	 */
	public function save( array $files ) {
		$keep  = array();
		$bytes = 0;

		foreach ( $files as $path => $text ) {
			$path = (string) $path;
			$text = (string) $text;

			if ( null === $this->kind( $path ) ) {
				continue;
			}

			$bytes += strlen( $text );

			if ( $bytes > self::MAX_BYTES ) {
				break;
			}

			$keep[ $path ] = $text;
		}

		if ( $keep ) {
			set_transient( $this->key(), $keep, self::LIFETIME );
		} else {
			delete_transient( $this->key() );
		}

		return count( $keep );
	}

	/**
	 * A file was saved: its draft is out of date.
	 */
	public function forget( $path ) {
		$drafts = $this->all();

		if ( isset( $drafts[ $path ] ) ) {
			unset( $drafts[ $path ] );
			$this->save( $drafts );
		}
	}

	public function all() {
		$drafts = get_transient( $this->key() );

		return is_array( $drafts ) ? $drafts : array();
	}

	/**
	 * The draft of a template or part, by its slug, or null.
	 *
	 * @param string $type 'wp_template' or 'wp_template_part'
	 */
	public function markup( $type, $slug ) {
		if ( ! $this->active() ) {
			return null;
		}

		$folder = 'wp_template_part' === $type ? 'parts/' : 'templates/';
		$drafts = $this->all();
		$path   = self::THEME . $folder . $slug . '.html';

		return isset( $drafts[ $path ] ) ? $drafts[ $path ] : null;
	}

	// ---- Filters on the canvas page ----

	public function swap_templates( $templates ) {
		if ( is_array( $templates ) ) {
			foreach ( $templates as $template ) {
				$this->swap_template( $template );
			}
		}

		return $templates;
	}

	public function swap_template( $template ) {
		if ( ! $template instanceof WP_Block_Template || get_stylesheet() !== $template->theme ) {
			return $template;
		}

		// A copy saved in the Site Editor (source "custom") wins over the file anyway. Leave it.
		if ( 'theme' !== $template->source ) {
			return $template;
		}

		$draft = $this->markup( $template->type, $template->slug );

		if ( null !== $draft ) {
			$template->content = $draft;
		}

		return $template;
	}

	/**
	 * A part's script with unsaved changes: the theme enqueued its file (priority 10). Drop that
	 * and print the unsaved code in its place. An empty draft = no script.
	 */
	public function swap_script( $html, $block ) {
		// A part's slug, or a component's name: both own assets/js/components/{name}.js.
		$slug = sanitize_key( (string) ( $block['attrs']['slug'] ?? ( $block['attrs']['name'] ?? '' ) ) );

		if ( '' === $slug || '' === trim( $html ) || ! $this->active() ) {
			return $html;
		}

		$drafts = $this->all();
		$path   = self::THEME . 'assets/js/components/' . $slug . '.js';

		if ( ! isset( $drafts[ $path ] ) ) {
			return $html;
		}

		wp_dequeue_script( 'desk-' . $slug );

		$handle = 'desk-draft-' . $slug;

		if ( '' !== trim( $drafts[ $path ] ) && ! wp_script_is( $handle, 'enqueued' ) ) {
			wp_register_script( $handle, false, array(), null, array( 'in_footer' => true ) ); // phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion
			wp_add_inline_script( $handle, $drafts[ $path ] );
			wp_enqueue_script( $handle );
		}

		return $html;
	}

	// ---- Helpers ----

	/**
	 * 'template' | 'part' | 'script', or null for a file that has no live preview here.
	 */
	private function kind( $path ) {
		if ( preg_match( '#^' . preg_quote( self::THEME, '#' ) . 'templates/[a-z0-9-]+\.html$#', $path ) ) {
			return 'template';
		}

		if ( preg_match( '#^' . preg_quote( self::THEME, '#' ) . 'parts/[a-z0-9-]+\.html$#', $path ) ) {
			return 'part';
		}

		if ( preg_match( '#^' . preg_quote( self::THEME, '#' ) . 'components/[a-z0-9-]+\.html$#', $path ) ) {
			return 'component';
		}

		if ( preg_match( '#^' . preg_quote( self::THEME, '#' ) . 'assets/js/components/[a-z0-9-]+\.js$#', $path ) ) {
			return 'script';
		}

		return null;
	}

	// The canvas page, seen by an administrator (Studio is local only).
	private function active() {
		return isset( $_GET['desk-preview'] ) && current_user_can( 'manage_options' ); // phpcs:ignore WordPress.Security.NonceVerification
	}

	private function key() {
		return self::KEY . get_current_user_id();
	}
}
