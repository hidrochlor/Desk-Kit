<?php
/**
 * The upload files a site needs: every image the theme and the content use. With the Uploads
 * switch off, a deploy still sends these, so a section or an item never shows
 * a broken image on a server that does not have it yet (a new staging site starts empty).
 *
 * An image is "used" when a theme file (template, part, component, SCSS, CSS, theme.json) or a
 * content file (desk-content: pages, posts, items) points at one of its files, names it by id
 * (wp-image-N) or has it as featured image. Every file of a used image goes: the served file, its
 * sizes and the kept original (srcset and Re-make need them).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Used_Uploads {

	/** Folders whose files are scanned (relative to wp-content). Media entries are not uses. */
	const SCAN = array( 'themes/desk-theme', 'desk-content/page', 'desk-content/post' );

	private $index;

	/**
	 * @param array $sends Settings > Deploy switches (theme, pages, posts, items).
	 * @return string[] Paths relative to wp-content ("uploads/2026/11/x.webp"), existing here.
	 */
	public function paths( array $sends ) {
		$files = $this->scanned( $sends );
		$ids   = array();
		$refs  = array();

		foreach ( $files as $file ) {
			$text = (string) file_get_contents( $file );

			// Addresses of upload files, plain or JSON-escaped ("uploads\/2026\/11\/x.webp", "uploads/desk/2026/11/x.webp").
			if ( preg_match_all( '#uploads(?:/|\\\\/)((?:desk(?:/|\\\\/))?\d{4}(?:/|\\\\/)\d{2}(?:/|\\\\/)[^"\'\s()<>?\#\\\\]+)#', $text, $found ) ) {
				foreach ( $found[1] as $rel ) {
					$refs[ str_replace( '\\/', '/', $rel ) ] = true;
				}
			}

			if ( preg_match_all( '/\bwp-image-(\d+)\b/', $text, $found ) ) {
				foreach ( $found[1] as $id ) {
					$ids[ (int) $id ] = true;
				}
			}

			// Content files: the featured image and the images of image blocks, by hidden id.
			if ( false !== strpos( $file, '/desk-content/' ) ) {
				$data = Desk_Studio_Content_Export::read( $file );

				foreach ( array_merge( array( $data['thumbnail'] ?? '' ), array_values( (array) ( $data['media'] ?? array() ) ) ) as $uid ) {
					$id = $uid ? $this->by_uid( (string) $uid ) : 0;

					if ( $id ) {
						$ids[ $id ] = true;
					}
				}
			}
		}

		$index = $this->index();
		$paths = array();

		foreach ( array_keys( $refs ) as $rel ) {
			if ( isset( $index['owner'][ $rel ] ) ) {
				$ids[ $index['owner'][ $rel ] ] = true;
			} elseif ( is_file( WP_CONTENT_DIR . '/uploads/' . $rel ) ) {
				$paths[ 'uploads/' . $rel ] = true; // A file with no Media Library entry.
			}
		}

		foreach ( array_keys( $ids ) as $id ) {
			foreach ( $index['files'][ $id ] ?? array() as $rel ) {
				if ( is_file( WP_CONTENT_DIR . '/uploads/' . $rel ) ) {
					$paths[ 'uploads/' . $rel ] = true;
				}
			}
		}

		return array_keys( $paths );
	}

	/** The theme and content files a deploy sends, by the switches. */
	private function scanned( array $sends ) {
		$folders = array();

		if ( ! empty( $sends['theme'] ) ) {
			$folders[] = 'themes/desk-theme';
		}

		if ( ! empty( $sends['pages'] ) ) {
			$folders[] = 'desk-content/page';
		}

		if ( ! empty( $sends['posts'] ) ) {
			$folders[] = 'desk-content/post';
		}

		if ( ! empty( $sends['items'] ) ) {
			foreach ( glob( WP_CONTENT_DIR . '/desk-content/*', GLOB_ONLYDIR ) ?: array() as $dir ) {
				if ( ! in_array( basename( $dir ), array( 'page', 'post', 'media' ), true ) ) {
					$folders[] = 'desk-content/' . basename( $dir );
				}
			}
		}

		$files = array();

		foreach ( $folders as $folder ) {
			$dir = WP_CONTENT_DIR . '/' . $folder;

			if ( ! is_dir( $dir ) ) {
				continue;
			}

			$walk = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $dir, FilesystemIterator::SKIP_DOTS ) );

			foreach ( $walk as $file ) {
				if ( $file->isFile() && preg_match( '/\.(html|json|scss|css|php)$/', $file->getFilename() ) ) {
					$files[] = str_replace( '\\', '/', $file->getPathname() );
				}
			}
		}

		return $files;
	}

	/** Every image's files: { files: id -> [rel], owner: rel -> id }. */
	private function index() {
		if ( null !== $this->index ) {
			return $this->index;
		}

		$this->index = array(
			'files' => array(),
			'owner' => array(),
		);

		$ids = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'inherit',
				'posts_per_page' => -1,
				'fields'         => 'ids',
			)
		);

		foreach ( $ids as $id ) {
			$attached = (string) get_post_meta( $id, '_wp_attached_file', true );

			if ( '' === $attached ) {
				continue;
			}

			$dir  = dirname( $attached );
			$dir  = '.' === $dir ? '' : $dir . '/';
			$meta = wp_get_attachment_metadata( $id );
			$meta = is_array( $meta ) ? $meta : array();
			$list = array( $attached );

			if ( ! empty( $meta['original_image'] ) ) {
				$list[] = $dir . $meta['original_image'];
			}

			foreach ( $meta['sizes'] ?? array() as $size ) {
				if ( ! empty( $size['file'] ) ) {
					$list[] = $dir . $size['file'];
				}
			}

			$this->index['files'][ $id ] = array_values( array_unique( $list ) );

			foreach ( $this->index['files'][ $id ] as $rel ) {
				$this->index['owner'][ $rel ] = $id;
			}
		}

		return $this->index;
	}

	private function by_uid( $uid ) {
		$ids = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'inherit',
				'meta_key'       => '_desk_uid', // phpcs:ignore WordPress.DB.SlowDBQuery
				'meta_value'     => $uid, // phpcs:ignore WordPress.DB.SlowDBQuery
				'fields'         => 'ids',
				'posts_per_page' => 1,
			)
		);

		return $ids ? (int) $ids[0] : 0;
	}
}
