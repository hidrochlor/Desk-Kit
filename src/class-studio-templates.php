<?php
/**
 * Templates: the files in templates/ (home, single, archive and so on),
 * and the page the canvas should show for each.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Templates {

	const DIR = 'themes/desk-theme/templates';

	/**
	 * The pages a site may have as real pages, each with its own template (page-{slug}.html).
	 * Anything else is content of a post type (Content hub).
	 */
	const PAGES = array(
		'about'                => 'About',
		'contact'              => 'Contact',
		'privacy-policy'       => 'Privacy policy',
		'terms-and-conditions' => 'Terms and conditions',
	);

	/** Templates that must stay: the home template is the fallback for everything. */
	const KEEP = array( 'index' );

	/**
	 * The Runtime plugin makes a page exist for every page-{slug}.html (here and on the server).
	 * Asked to do it now after a page template changed, so the canvas has the page at once.
	 */
	private function sync_pages() {
		if ( class_exists( 'Desk_Pages' ) ) {
			( new Desk_Pages() )->maybe_sync();
		}
	}

	public function is_valid_slug( $slug ) {
		return '404' === $slug || 1 === preg_match( '/^[a-z][a-z0-9-]{0,40}$/', (string) $slug );
	}

	public function path( $slug ) {
		return self::DIR . '/' . $slug . '.html';
	}

	/**
	 * Every template with a readable title and a preview address. The home template comes first.
	 */
	public function all() {
		$slugs = array();

		foreach ( (array) glob( WP_CONTENT_DIR . '/' . self::DIR . '/*.html' ) as $file ) {
			$slugs[] = basename( $file, '.html' );
		}

		usort(
			$slugs,
			function ( $a, $b ) {
				if ( 'index' === $a || 'index' === $b ) {
					return 'index' === $a ? -1 : 1;
				}

				return strcmp( $a, $b );
			}
		);

		$list = array();

		foreach ( $slugs as $slug ) {
			$list[] = array(
				'slug'    => $slug,
				'title'   => $this->title( $slug ),
				'file'    => $this->path( $slug ),
				'preview' => $this->preview( $slug ),
			);
		}

		return $list;
	}

	public function title( $slug ) {
		$names = array(
			'index'     => 'Home',
			'front-page' => 'Front page',
			'page'      => 'Page',
			'single'    => 'Single post',
			'archive'   => 'Archive',
			'search'    => 'Search',
			'404'       => 'Not found (404)',
		);

		if ( isset( $names[ $slug ] ) ) {
			return $names[ $slug ];
		}

		if ( preg_match( '/^page-(.+)$/', $slug, $m ) ) {
			return self::PAGES[ $m[1] ] ?? ucfirst( str_replace( '-', ' ', $m[1] ) );
		}

		if ( preg_match( '/^(single|archive)-(.+)$/', $slug, $m ) ) {
			return ucfirst( $m[1] ) . ': ' . str_replace( '-', ' ', $m[2] );
		}

		return ucfirst( str_replace( '-', ' ', $slug ) );
	}

	/**
	 * The address the canvas shows while this template is open.
	 */
	public function preview( $slug ) {
		$url = home_url( '/' );

		if ( preg_match( '/^single-(.+)$/', $slug, $m ) && post_type_exists( $m[1] ) ) {
			$url = $this->sample_post_url( $m[1], $url );
		} elseif ( preg_match( '/^archive-(.+)$/', $slug, $m ) && post_type_exists( $m[1] ) ) {
			$link = get_post_type_archive_link( $m[1] );
			$url  = $link ? $link : $url;
		} elseif ( preg_match( '/^page-(.+)$/', $slug, $m ) ) {
			$page = get_page_by_path( $m[1] );
			$url  = $page ? get_permalink( $page ) : $url;
		} elseif ( 'page' === $slug ) {
			$pages = get_posts( array( 'post_type' => 'page', 'numberposts' => 1 ) );
			$url   = $pages ? get_permalink( $pages[0] ) : $url;
		} elseif ( 'single' === $slug ) {
			$url = $this->sample_post_url( 'post', $url );
		}

		// desk-template: the canvas renders exactly this template (Desk_Studio_Preview), also when
		// WordPress would show another one there (no posts yet, archive off). Home keeps its plain address.
		$args = array( 'desk-preview' => '1' );

		if ( 'index' !== $slug ) {
			$args['desk-template'] = $slug;
		}

		return add_query_arg( $args, $url );
	}

	/**
	 * A post to show in a single template: the newest published one, else the newest draft
	 * (through its preview link, which administrators can open). $fallback when there is none.
	 */
	private function sample_post_url( $type, $fallback ) {
		$posts = get_posts(
			array(
				'post_type'   => $type,
				'post_status' => array( 'publish', 'future', 'draft', 'pending', 'private' ),
				'numberposts' => 20,
				'orderby'     => 'modified',
				'order'       => 'DESC',
			)
		);

		foreach ( $posts as $post ) {
			if ( 'publish' === $post->post_status ) {
				return get_permalink( $post );
			}
		}

		return $posts ? get_preview_post_link( $posts[0] ) : $fallback;
	}

	/**
	 * Creates templates/{slug}.html with the header, a main area and the footer. Never overwrites.
	 *
	 * @return true|WP_Error
	 */
	public function create( $slug ) {
		if ( ! $this->is_valid_slug( $slug ) ) {
			return new WP_Error( 'desk_studio_name', 'Use lowercase letters, numbers and dashes, starting with a letter (for example single-portfolio).', array( 'status' => 400 ) );
		}

		$abs = WP_CONTENT_DIR . '/' . $this->path( $slug );

		if ( file_exists( $abs ) ) {
			return new WP_Error( 'desk_studio_exists', 'A template with this name already exists.', array( 'status' => 409 ) );
		}

		$html = '<!-- wp:template-part {"slug":"header","tagName":"header","className":"site-header"} /-->' . "\n\n" .
			'<!-- wp:group {"tagName":"main","className":"site__main"} -->' . "\n" .
			'<main class="wp-block-group site__main">' . $this->starter( $slug ) . '</main>' . "\n" .
			'<!-- /wp:group -->' . "\n\n" .
			'<!-- wp:template-part {"slug":"footer","tagName":"footer"} /-->' . "\n";

		wp_mkdir_p( dirname( $abs ) );

		if ( false === file_put_contents( $abs, $html, LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_write', 'Could not create the template.', array( 'status' => 500 ) );
		}

		return true;
	}

	/**
	 * One of the PAGES: its template (page-{key}.html). The Runtime plugin makes the page exist
	 * (here at once, on the server after deploy).
	 *
	 * @return true|WP_Error
	 */
	public function create_page( $key ) {
		if ( ! isset( self::PAGES[ $key ] ) ) {
			return new WP_Error( 'desk_studio_page', 'Unknown page.', array( 'status' => 400 ) );
		}

		$result = $this->create( 'page-' . $key );

		if ( ! is_wp_error( $result ) ) {
			$this->sync_pages();
		}

		return $result;
	}

	/**
	 * Deletes templates/{slug}.html. The home template stays. Pages and posts are not touched.
	 *
	 * @return true|WP_Error
	 */
	public function delete( $slug ) {
		if ( ! $this->is_valid_slug( $slug ) || in_array( $slug, self::KEEP, true ) ) {
			return new WP_Error( 'desk_studio_keep', 'This template cannot be deleted.', array( 'status' => 400 ) );
		}

		$abs = WP_CONTENT_DIR . '/' . $this->path( $slug );

		if ( ! is_file( $abs ) || ! unlink( $abs ) ) {
			return new WP_Error( 'desk_studio_delete', 'Could not delete the template.', array( 'status' => 500 ) );
		}

		$this->sync_pages(); // the page itself stays in WordPress

		return true;
	}

	/**
	 * Renames templates/{from}.html to {to}.html. Never overwrites; the home template keeps its name.
	 *
	 * @return true|WP_Error
	 */
	public function rename( $from, $to ) {
		if ( ! $this->is_valid_slug( $from ) || in_array( $from, self::KEEP, true ) ) {
			return new WP_Error( 'desk_studio_keep', 'This template cannot be renamed.', array( 'status' => 400 ) );
		}

		if ( ! $this->is_valid_slug( $to ) ) {
			return new WP_Error( 'desk_studio_name', 'Use lowercase letters, numbers and dashes, starting with a letter.', array( 'status' => 400 ) );
		}

		$old = WP_CONTENT_DIR . '/' . $this->path( $from );
		$new = WP_CONTENT_DIR . '/' . $this->path( $to );

		if ( file_exists( $new ) ) {
			return new WP_Error( 'desk_studio_exists', 'A template with this name already exists.', array( 'status' => 409 ) );
		}

		if ( ! is_file( $old ) || ! rename( $old, $new ) ) {
			return new WP_Error( 'desk_studio_rename', 'Could not rename the template.', array( 'status' => 500 ) );
		}

		// page-contact-us.html gets its own /contact-us/ page; the old page is left as it is.
		$this->sync_pages();

		return true;
	}

	/** One template as the API returns it. */
	public function entry( $slug ) {
		return array(
			'slug'    => $slug,
			'title'   => $this->title( $slug ),
			'file'    => $this->path( $slug ),
			'preview' => $this->preview( $slug ),
		);
	}

	/** What goes inside <main> for a new template, by its kind. */
	private function starter( $slug ) {
		if ( 'archive' === $slug || 0 === strpos( $slug, 'archive-' ) ) {
			return '<!-- wp:query-title {"type":"archive"} /-->' . "\n\n" .
				'<!-- wp:query {"queryId":1,"query":{"inherit":true}} -->' . "\n" .
				'<div class="wp-block-query"><!-- wp:post-template -->' . "\n" .
				'<!-- wp:post-title {"isLink":true} /-->' . "\n\n" .
				'<!-- wp:post-excerpt /-->' . "\n" .
				'<!-- /wp:post-template --></div>' . "\n" .
				'<!-- /wp:query -->';
		}

		if ( '404' === $slug ) {
			return '<!-- wp:heading {"level":1} -->' . "\n" .
				'<h1 class="wp-block-heading">Page not found</h1>' . "\n" .
				'<!-- /wp:heading -->';
		}

		return '<!-- wp:post-title {"level":1} /-->' . "\n\n" . '<!-- wp:post-content /-->';
	}
}
