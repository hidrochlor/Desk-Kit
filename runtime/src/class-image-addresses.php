<?php
/**
 * Image addresses that survive a deploy.
 *
 * Studio writes an image into a theme file (a part, a component, a template) with the address and
 * id it has on the laptop: https://themadcopywriter.local/wp-content/uploads/2026/11/x.webp and
 * class wp-image-8 (a row in the laptop's database). The uploads folder deploys with the theme,
 * but the server has another address (and staging sits in /staging/) and another database.
 *
 * While an image block is drawn:
 * - An address that points at an uploads file this server has is rewritten to this server's
 *   uploads address. Addresses of files it does not have (images on other sites) stay as they are.
 * - When this server's database knows the file (the laptop, or an image uploaded on the server),
 *   WordPress adds the responsive sizes (srcset) and width/height as usual.
 * - When it does not (a deployed file has no Media Library entry), the laptop's wp-image-N class
 *   is dropped (that id is another image here, or none) and srcset, sizes, width and height are
 *   built from the files next to it: WordPress names each size {name}-{width}x{height}.{ext}.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Image_Addresses {

	/** folder => its file names, read once per request. */
	private $folders = array();

	public function register() {
		// After Desk_Images (10): its swap to WebP works on the address the block was saved with.
		add_filter( 'render_block_core/image', array( $this, 'block' ), 11 );
	}

	public function block( $html ) {
		if ( false === strpos( $html, '/uploads/' ) ) {
			return $html;
		}

		$tags = new WP_HTML_Tag_Processor( $html );

		while ( $tags->next_tag( 'img' ) ) {
			$this->fix( $tags );
		}

		return $tags->get_updated_html();
	}

	private function fix( WP_HTML_Tag_Processor $tags ) {
		$relative = $this->relative( (string) $tags->get_attribute( 'src' ) );

		if ( null === $relative ) {
			return;
		}

		$uploads = wp_get_upload_dir();
		$url     = $uploads['baseurl'] . '/' . str_replace( '%2F', '/', rawurlencode( $relative ) );

		$tags->set_attribute( 'src', $url );

		if ( $this->known( $tags, $relative ) ) {
			return;
		}

		foreach ( iterator_to_array( $tags->class_list(), false ) as $class ) {
			if ( preg_match( '/^wp-image-\d+$/', $class ) ) {
				$tags->remove_class( $class );
			}
		}

		$this->sizes_from_disk( $tags, $uploads['basedir'] . '/' . $relative, $url );
	}

	/**
	 * The path inside the uploads folder ("2026/11/x.webp") when the address points at an uploads
	 * file this server has, else null.
	 */
	private function relative( $src ) {
		$path = (string) wp_parse_url( $src, PHP_URL_PATH );

		if ( ! preg_match( '#/wp-content/uploads/(.+)$#', $path, $match ) ) {
			return null;
		}

		$relative = rawurldecode( $match[1] );

		if ( str_contains( $relative, '..' ) || ! is_file( wp_get_upload_dir()['basedir'] . '/' . $relative ) ) {
			return null;
		}

		return $relative;
	}

	/** Does the image's wp-image-N attachment here hold this very file (full size or one of its sizes)? */
	private function known( WP_HTML_Tag_Processor $tags, $relative ) {
		$id = 0;

		foreach ( iterator_to_array( $tags->class_list(), false ) as $class ) {
			if ( preg_match( '/^wp-image-(\d+)$/', $class, $match ) ) {
				$id = (int) $match[1];
			}
		}

		$meta = $id ? wp_get_attachment_metadata( $id ) : null;

		if ( empty( $meta['file'] ) ) {
			return false;
		}

		if ( $meta['file'] === $relative ) {
			return true;
		}

		$folder = dirname( $meta['file'] );

		foreach ( (array) ( $meta['sizes'] ?? array() ) as $size ) {
			if ( ! empty( $size['file'] ) && $folder . '/' . $size['file'] === $relative ) {
				return true;
			}
		}

		return false;
	}

	/** srcset, sizes, width and height from the image's own files, as WordPress would write them. */
	private function sizes_from_disk( WP_HTML_Tag_Processor $tags, $file, $url ) {
		$size = wp_getimagesize( $file );

		if ( ! $size ) {
			return;
		}

		list( $width, $height ) = $size;

		if ( null === $tags->get_attribute( 'width' ) && null === $tags->get_attribute( 'height' ) ) {
			$tags->set_attribute( 'width', (string) $width );
			$tags->set_attribute( 'height', (string) $height );
		}

		if ( null !== $tags->get_attribute( 'srcset' ) ) {
			return;
		}

		$ext     = pathinfo( $file, PATHINFO_EXTENSION );
		$stem    = preg_replace( '/-scaled$/', '', pathinfo( $file, PATHINFO_FILENAME ) );
		$pattern = '/^' . preg_quote( $stem, '/' ) . '-(\d+)x(\d+)\.' . preg_quote( $ext, '/' ) . '$/';
		$bytes   = (int) filesize( $file );
		$sources = array( $width => $url );

		foreach ( $this->files( dirname( $file ) ) as $name ) {
			if ( ! preg_match( $pattern, $name, $match ) ) {
				continue;
			}

			$w = (int) $match[1];
			$h = (int) $match[2];

			// Same rules as WordPress and Desk_Images: same shape, narrower, not heavier than the full image.
			if ( $w >= $width || ! wp_image_matches_ratio( $width, $height, $w, $h ) || filesize( dirname( $file ) . '/' . $name ) > $bytes ) {
				continue;
			}

			$sources[ $w ] = dirname( $url ) . '/' . rawurlencode( $name );
		}

		if ( count( $sources ) < 2 ) {
			return;
		}

		ksort( $sources );

		$list = array();

		foreach ( $sources as $w => $source ) {
			$list[] = $source . ' ' . $w . 'w';
		}

		$tags->set_attribute( 'srcset', implode( ', ', $list ) );
		$tags->set_attribute( 'sizes', '(max-width: ' . $width . 'px) 100vw, ' . $width . 'px' );
	}

	private function files( $folder ) {
		if ( ! isset( $this->folders[ $folder ] ) ) {
			$this->folders[ $folder ] = is_dir( $folder ) ? (array) scandir( $folder ) : array();
		}

		return $this->folders[ $folder ];
	}
}
