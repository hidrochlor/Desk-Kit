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

	public function is_valid_slug( $slug ) {
		return 1 === preg_match( '/^[a-z][a-z0-9-]{0,40}$/', (string) $slug );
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
			$posts = get_posts( array( 'post_type' => $m[1], 'numberposts' => 1 ) );
			$url   = $posts ? get_permalink( $posts[0] ) : $url;
		} elseif ( preg_match( '/^archive-(.+)$/', $slug, $m ) && post_type_exists( $m[1] ) ) {
			$link = get_post_type_archive_link( $m[1] );
			$url  = $link ? $link : $url;
		} elseif ( 'page' === $slug ) {
			$pages = get_posts( array( 'post_type' => 'page', 'numberposts' => 1 ) );
			$url   = $pages ? get_permalink( $pages[0] ) : $url;
		} elseif ( 'single' === $slug ) {
			$posts = get_posts( array( 'post_type' => 'post', 'numberposts' => 1 ) );
			$url   = $posts ? get_permalink( $posts[0] ) : $url;
		}

		return add_query_arg( 'desk-preview', '1', $url );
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
