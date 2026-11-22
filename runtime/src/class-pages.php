<?php
/**
 * Real pages from the theme's templates, the way WordPress picks them: templates/page-{slug}.html
 * is used by the page whose address is /{slug}/. For every such template a page with that slug is
 * made to exist on this site (local, staging, live): an empty published page titled from the slug
 * ("privacy-policy" -> "Privacy policy"). Pages are never renamed or deleted.
 *
 * Runs only when the set of page templates changed since the last run.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Pages {

	const OPTION = 'desk_runtime_pages_synced';

	/** Slugs of the theme's page-{slug}.html templates. */
	public function slugs() {
		$slugs = array();
		$files = glob( get_stylesheet_directory() . '/templates/page-*.html' );

		foreach ( $files ? $files : array() as $file ) {
			$slugs[] = substr( basename( $file, '.html' ), 5 );
		}

		sort( $slugs );
		return $slugs;
	}

	public function maybe_sync() {
		$slugs = $this->slugs();
		$hash  = md5( implode( ',', $slugs ) );

		if ( get_option( self::OPTION ) !== $hash ) {
			$this->sync( $slugs );
			update_option( self::OPTION, $hash, true );
		}
	}

	public function sync( array $slugs ) {
		foreach ( $slugs as $slug ) {
			$slug = sanitize_title( $slug );
			$page = '' === $slug ? null : get_page_by_path( $slug, OBJECT, 'page' );

			if ( '' === $slug || ( $page && 'trash' !== $page->post_status ) ) {
				continue;
			}

			wp_insert_post(
				array(
					'post_type'   => 'page',
					'post_title'  => ucfirst( str_replace( '-', ' ', $slug ) ),
					'post_name'   => $slug,
					'post_status' => 'publish',
				)
			);
		}
	}
}
