<?php
/**
 * Images as WebP. A photo saved as PNG or JPEG is many times bigger than the same photo as WebP
 * (the home page's 1366px PNG: 617 KB; as WebP: 23 KB). Every current browser shows WebP.
 *
 * - Uploads: WordPress writes the image and all its sizes as WebP (the PNG/JPEG original is kept
 *   in the uploads folder as "original_image"; the Media Library and pages use the WebP).
 * - Unless the WebP is not smaller: flat graphics (UI screenshots, logos) are often smaller as PNG.
 *   Then the WebP files go and the original (with its sizes in its own format) is served.
 * - Older uploads: converted a few at a time while an administrator uses the dashboard
 *   (5 per page view), so a big library never times out. Done once per image.
 * - Image blocks saved before the conversion still name the old .png/.jpg in their HTML: on the
 *   page that address is swapped for the WebP one.
 * - Lazy loading by section: an image in the first section under the header loads at once (it is
 *   likely on screen); images in every later section get loading="lazy". WordPress's own guess
 *   treats every image on a page without a post loop (the home page) as near the top.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Images {

	const SOURCES = array( 'image/png', 'image/jpeg' );
	const BATCH   = 5;
	const FLAG    = '_desk_webp_done'; // attachment meta: converted
	const DONE    = 'desk_images_converted'; // option: every older image has been converted
	const QUALITY = '_desk_webp_quality'; // attachment meta: the WebP quality it was made at
	const KEPT    = '_desk_webp_kept'; // attachment meta: the original was kept (WebP came out bigger)
	const DEFAULT_QUALITY = 82;

	/** Template parts being drawn, as their place on the page (1 = first section under the header, 0 = header). */
	private $stack = array();
	private $parts = 0;

	public function register() {
		add_filter( 'image_editor_output_format', array( $this, 'output_format' ) );
		add_filter( 'wp_editor_set_quality', array( $this, 'quality' ), 10, 2 );
		add_filter( 'render_block_core/image', array( $this, 'swap_block' ), 10, 2 );
		add_filter( 'pre_render_block', array( $this, 'enter_part' ), 10, 2 );
		add_filter( 'render_block_core/template-part', array( $this, 'leave_part' ), 1 );
		add_filter( 'wp_generate_attachment_metadata', array( $this, 'note_quality' ), 20, 2 );
		add_filter( 'wp_calculate_image_srcset', array( $this, 'drop_heavier_sizes' ), 10, 5 );
		add_action( 'admin_init', array( $this, 'convert_older' ) );
	}

	/**
	 * A smaller size that weighs more than the full image is no use (resized flat graphics often
	 * do: the 1024px PNG of a 1103px screenshot was 73 KB, the full one 36 KB). Left out of
	 * srcset, the browser takes the full image instead.
	 */
	public function drop_heavier_sizes( $sources, $size_array, $image_src, $image_meta, $attachment_id ) {
		$full = (int) ( $image_meta['filesize'] ?? 0 );

		if ( ! $full || ! is_array( $sources ) || empty( $image_meta['sizes'] ) ) {
			return $sources;
		}

		$heavy = array();

		foreach ( $image_meta['sizes'] as $size ) {
			if ( ! empty( $size['file'] ) && (int) ( $size['filesize'] ?? 0 ) > $full ) {
				$heavy[] = $size['file'];
			}
		}

		foreach ( $sources as $width => $source ) {
			if ( isset( $source['url'] ) && in_array( wp_basename( $source['url'] ), $heavy, true ) ) {
				unset( $sources[ $width ] );
			}
		}

		return $sources;
	}

	/**
	 * The quality new WebP images are made at (settings.json imageQuality, 40-100).
	 */
	public static function current_quality() {
		$value = ( new Desk_Settings( DESK_RUNTIME_DIR . 'settings.json' ) )->value( 'imageQuality' );

		return $value ? max( 40, min( 100, (int) $value ) ) : self::DEFAULT_QUALITY;
	}

	/**
	 * After WordPress made an image (upload or conversion): remember the quality its WebP files
	 * were made at, so Studio can tell which ones a quality change has not reached yet.
	 */
	public function note_quality( $metadata, $attachment_id ) {
		$file = is_array( $metadata ) ? (string) ( $metadata['file'] ?? '' ) : '';

		if ( 'webp' !== strtolower( pathinfo( $file, PATHINFO_EXTENSION ) ) || empty( $metadata['original_image'] ) ) {
			return $metadata;
		}

		update_post_meta( $attachment_id, self::FLAG, 1 );

		$webp     = get_attached_file( $attachment_id );
		$original = wp_get_original_image_path( $attachment_id );

		if ( $webp && $original && is_file( $webp ) && is_file( $original ) && filesize( $webp ) >= filesize( $original ) ) {
			return $this->keep_original( $attachment_id, $metadata, $webp, $original );
		}

		update_post_meta( $attachment_id, self::QUALITY, self::current_quality() );
		delete_post_meta( $attachment_id, self::KEPT );

		return $metadata;
	}

	/**
	 * The WebP came out bigger than the original: delete the WebP files and serve the original,
	 * with its sizes made again in its own format.
	 */
	private function keep_original( $attachment_id, $metadata, $webp, $original ) {
		$dir = trailingslashit( dirname( $webp ) );

		foreach ( ( $metadata['sizes'] ?? array() ) as $size ) {
			if ( ! empty( $size['file'] ) && is_file( $dir . $size['file'] ) ) {
				wp_delete_file( $dir . $size['file'] );
			}
		}

		wp_delete_file( $webp );
		update_attached_file( $attachment_id, $original );

		// Its sizes in its own format: no WebP mapping, and no second pass through this check.
		remove_filter( 'image_editor_output_format', array( $this, 'output_format' ) );
		remove_filter( 'wp_generate_attachment_metadata', array( $this, 'note_quality' ), 20 );

		$fresh = wp_create_image_subsizes( $original, $attachment_id );

		add_filter( 'image_editor_output_format', array( $this, 'output_format' ) );
		add_filter( 'wp_generate_attachment_metadata', array( $this, 'note_quality' ), 20, 2 );

		update_post_meta( $attachment_id, self::KEPT, 1 );
		delete_post_meta( $attachment_id, self::QUALITY );

		return is_array( $fresh ) && ! empty( $fresh['file'] ) ? $fresh : $metadata;
	}

	/**
	 * WebP quality from settings.json (imageQuality, Studio > Content hub > Media). 82 by default.
	 */
	public function quality( $quality, $mime ) {
		if ( 'image/webp' !== $mime ) {
			return $quality;
		}

		return self::current_quality();
	}

	/**
	 * PNG and JPEG are written as WebP (the image itself and its sizes).
	 */
	public function output_format( $formats ) {
		if ( wp_image_editor_supports( array( 'mime_type' => 'image/webp' ) ) ) {
			foreach ( self::SOURCES as $mime ) {
				$formats[ $mime ] = 'image/webp';
			}
		}

		return $formats;
	}

	/**
	 * An Image block keeps the address it was saved with. Point it at the WebP while the block is
	 * drawn: WordPress matches that address to the image's files afterwards, to add its size,
	 * srcset and lazy loading.
	 */
	public function swap_block( $html, $block ) {
		$html          = $this->lazy( $html );
		$attachment_id = (int) ( $block['attrs']['id'] ?? 0 );
		$metadata      = $attachment_id ? wp_get_attachment_metadata( $attachment_id ) : null;

		if ( empty( $metadata['original_image'] ) ) {
			return $html;
		}

		$current = wp_get_attachment_url( $attachment_id );
		$old     = trailingslashit( dirname( $current ) ) . $metadata['original_image'];

		return $current && $old !== $current ? str_replace( $old . '"', $current . '"', $html ) : $html;
	}

	/**
	 * Before a block is drawn: note which section (template part) we are in.
	 */
	public function enter_part( $pre, $block ) {
		if ( 'core/template-part' === ( $block['blockName'] ?? '' ) ) {
			$header        = 'header' === ( $block['attrs']['slug'] ?? '' ) || 'header' === ( $block['attrs']['tagName'] ?? '' );
			$this->stack[] = $header ? 0 : ++$this->parts;
		}

		return $pre;
	}

	public function leave_part( $html ) {
		array_pop( $this->stack );
		return $html;
	}

	/**
	 * An image in the second section or later: loading="lazy" (unless the block chose already).
	 */
	private function lazy( $html ) {
		$place = $this->stack ? max( $this->stack ) : 0;

		if ( $place < 2 ) {
			return $html;
		}

		$tags = new WP_HTML_Tag_Processor( $html );

		while ( $tags->next_tag( 'img' ) ) {
			if ( null === $tags->get_attribute( 'loading' ) ) {
				$tags->set_attribute( 'loading', 'lazy' );
			}
		}

		return $tags->get_updated_html();
	}

	/**
	 * Older uploads: a few per dashboard page view, until all are done.
	 */
	public function convert_older() {
		if ( get_option( self::DONE ) || ! current_user_can( 'upload_files' ) || wp_doing_ajax() || ! wp_image_editor_supports( array( 'mime_type' => 'image/webp' ) ) ) {
			return;
		}

		$ids = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'inherit',
				'post_mime_type' => self::SOURCES,
				'posts_per_page' => self::BATCH,
				'fields'         => 'ids',
				// phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query
				'meta_query'     => array(
					array(
						'key'     => self::FLAG,
						'compare' => 'NOT EXISTS',
					),
				),
			)
		);

		if ( ! $ids ) {
			update_option( self::DONE, 1, false );
			return;
		}

		foreach ( $ids as $id ) {
			$this->convert( $id );
			update_post_meta( $id, self::FLAG, 1 );
		}
	}

	/**
	 * Writes an image and its sizes again, as WebP. The old sizes (PNG/JPEG) are deleted; the
	 * original upload is kept (WordPress names it "original_image").
	 */
	public function convert( $attachment_id, $again = false ) {
		require_once ABSPATH . 'wp-admin/includes/image.php';

		$file = get_attached_file( $attachment_id );
		$old  = wp_get_attachment_metadata( $attachment_id );

		if ( ! $file || ! is_file( $file ) ) {
			return false;
		}

		if ( 'webp' !== strtolower( pathinfo( $file, PATHINFO_EXTENSION ) ) && get_post_meta( $attachment_id, self::KEPT, true ) && ! $again ) {
			return false; // kept as the original on purpose (WebP was bigger)
		}

		if ( 'webp' === strtolower( pathinfo( $file, PATHINFO_EXTENSION ) ) ) {
			$original = wp_get_original_image_path( $attachment_id );

			// Already WebP: only "again" (a new quality) makes it once more, from the original.
			if ( ! $again || ! $original || $original === $file || ! is_file( $original ) ) {
				return false;
			}

			$dir = trailingslashit( dirname( $file ) );

			foreach ( ( $old['sizes'] ?? array() ) as $size ) {
				if ( ! empty( $size['file'] ) && is_file( $dir . $size['file'] ) ) {
					wp_delete_file( $dir . $size['file'] );
				}
			}

			wp_delete_file( $file );
			update_attached_file( $attachment_id, $original );
			$file = $original;
			$old  = array();
		}

		$metadata = wp_generate_attachment_metadata( $attachment_id, $file );

		if ( ! is_array( $metadata ) || empty( $metadata['file'] ) ) {
			return false;
		}

		wp_update_attachment_metadata( $attachment_id, $metadata );

		$dir  = trailingslashit( dirname( $file ) );
		$keep = array_map( fn( $size ) => $size['file'], $metadata['sizes'] ?? array() );

		foreach ( ( $old['sizes'] ?? array() ) as $size ) {
			if ( ! empty( $size['file'] ) && ! in_array( $size['file'], $keep, true ) && is_file( $dir . $size['file'] ) ) {
				wp_delete_file( $dir . $size['file'] );
			}
		}

		return true;
	}
}
