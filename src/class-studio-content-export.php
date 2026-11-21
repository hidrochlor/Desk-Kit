<?php
/**
 * Content as files, so it travels with the same Git push as the theme (Victor: one Deploy
 * button, switches in Settings). Writes this laptop's pages, blog posts, Content hub items and
 * Media Library entries into wp-content/desk-content/, one file per item:
 *
 *   desk-content/site.php            this laptop's home and uploads address
 *   desk-content/{type}/{uid}.php    a page, post or item
 *   desk-content/media/{uid}.php     a Media Library entry (the image files travel in uploads/)
 *
 * Each file is "<?php exit; ?>" + JSON, so a browser asking for it gets nothing. Runtime on the
 * server (Desk_Content_Import) reads them after each deploy and creates or updates the posts,
 * matched by their hidden id (_desk_uid). The server's own posts, comments and form entries have
 * no such id and are never touched; nothing is deleted there.
 *
 * Only the kinds switched on are written; a switched-off kind keeps its files as they were.
 * An item deleted here loses its file (the server keeps the post).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Content_Export {

	const DIR      = 'desk-content';
	const UID      = '_desk_uid';
	const GUARD    = "<?php exit; ?>\n";
	const STATUSES = array( 'publish', 'draft', 'pending', 'private', 'future' );

	/** Runtime's notes about each image's WebP, copied with it. */
	const MEDIA_META = array( '_desk_webp_quality', '_desk_webp_kept', '_desk_webp_done' );

	private $seen = array();

	public static function dir() {
		return WP_CONTENT_DIR . '/' . self::DIR;
	}

	/**
	 * Writes the files for the kinds switched on.
	 *
	 * @param array $kinds { pages: bool, posts: bool, items: bool }
	 * @return array Path (relative to wp-content) -> { label, title } for the Deploy list.
	 */
	public function export( array $kinds ) {
		$types = $this->types( $kinds );

		if ( ! $types ) {
			return $this->labels();
		}

		wp_mkdir_p( self::dir() . '/media' );
		$this->write( self::dir() . '/index.php', "<?php\n// Silence is golden.\n" );
		$this->write(
			self::dir() . '/site.php',
			self::GUARD . $this->json(
				array(
					'home'    => home_url(),
					'uploads' => wp_upload_dir()['baseurl'],
				)
			)
		);

		$media = $this->media();
		$this->sync_folder( 'media', $media );
		$this->sync_items( $types, $media );

		return $this->labels();
	}

	/** Content hub types (from Runtime's schema), pages, blog posts: slug -> { label, fields }. */
	private function types( array $kinds ) {
		$dir   = WP_CONTENT_DIR . '/plugins/desk-runtime/schema/';
		$types = array();

		if ( ! empty( $kinds['pages'] ) ) {
			$types['page'] = array(
				'label'  => 'Page',
				'fields' => array(),
			);
		}

		if ( ! empty( $kinds['posts'] ) ) {
			$types['post'] = array(
				'label'  => 'Post',
				'fields' => array(),
			);
		}

		if ( ! empty( $kinds['items'] ) ) {
			foreach ( glob( $dir . 'post-types/*.json' ) ? glob( $dir . 'post-types/*.json' ) : array() as $file ) {
				$data = json_decode( (string) file_get_contents( $file ), true );

				if ( is_array( $data ) && ! empty( $data['slug'] ) ) {
					$types[ $data['slug'] ] = array(
						'label'  => (string) ( $data['singular'] ?? $data['slug'] ),
						'fields' => array(),
					);
				}
			}

			foreach ( glob( $dir . 'fields/*.json' ) ? glob( $dir . 'fields/*.json' ) : array() as $file ) {
				$data = json_decode( (string) file_get_contents( $file ), true );
				$type = is_array( $data ) ? (string) ( $data['post_type'] ?? '' ) : '';

				if ( isset( $types[ $type ] ) ) {
					foreach ( $data['fields'] ?? array() as $field ) {
						if ( ! empty( $field['key'] ) ) {
							$types[ $type ]['fields'][] = (string) $field['key'];
						}
					}
				}
			}
		}

		return $types;
	}

	/** The hidden id of a post here, made the first time (and made new if a copy shares it). */
	private function uid( $id ) {
		$uid = (string) get_post_meta( $id, self::UID, true );

		if ( '' === $uid || ( isset( $this->seen[ $uid ] ) && $this->seen[ $uid ] !== $id ) ) {
			$uid = str_replace( '-', '', wp_generate_uuid4() );
			update_post_meta( $id, self::UID, $uid );
		}

		$this->seen[ $uid ] = $id;
		return $uid;
	}

	/** Every image in the Media Library: attachment id -> data. */
	private function media() {
		$ids  = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'inherit',
				'posts_per_page' => -1,
				'fields'         => 'ids',
				'orderby'        => 'ID',
				'order'          => 'ASC',
			)
		);
		$list = array();

		foreach ( $ids as $id ) {
			$file = (string) get_post_meta( $id, '_wp_attached_file', true );

			if ( '' === $file ) {
				continue;
			}

			$post = get_post( $id );
			$item = array(
				'uid'         => $this->uid( $id ),
				'file'        => $file,
				'mime'        => $post->post_mime_type,
				'title'       => $post->post_title,
				'caption'     => $post->post_excerpt,
				'description' => $post->post_content,
				'alt'         => (string) get_post_meta( $id, '_wp_attachment_image_alt', true ),
				'date'        => $post->post_date,
				'metadata'    => wp_get_attachment_metadata( $id ),
				'meta'        => array(),
			);

			foreach ( self::MEDIA_META as $key ) {
				$item['meta'][ $key ] = (string) get_post_meta( $id, $key, true );
			}

			$list[ $id ] = $item;
		}

		return $list;
	}

	private function sync_items( array $types, array $media ) {
		$posts = get_posts(
			array(
				'post_type'      => array_keys( $types ),
				'post_status'    => self::STATUSES,
				'posts_per_page' => -1,
				'orderby'        => 'ID',
				'order'          => 'ASC',
			)
		);

		// Uids for every post first, so a child can name its parent's.
		foreach ( $posts as $post ) {
			$this->uid( $post->ID );
		}

		$by_type = array_fill_keys( array_keys( $types ), array() );

		foreach ( $posts as $post ) {
			$meta = array();

			foreach ( $types[ $post->post_type ]['fields'] as $key ) {
				$value        = get_post_meta( $post->ID, $key, true );
				$meta[ $key ] = is_scalar( $value ) ? (string) $value : $value;
			}

			$template = (string) get_post_meta( $post->ID, '_wp_page_template', true );

			if ( '' !== $template ) {
				$meta['_wp_page_template'] = $template;
			}

			$thumb = (int) get_post_thumbnail_id( $post );
			$item  = array(
				'uid'       => (string) get_post_meta( $post->ID, self::UID, true ),
				'type'      => $post->post_type,
				'slug'      => $post->post_name,
				'title'     => $post->post_title,
				'status'    => $post->post_status,
				'date'      => $post->post_date,
				'order'     => (int) $post->menu_order,
				'parent'    => $post->post_parent ? (string) get_post_meta( $post->post_parent, self::UID, true ) : '',
				'thumbnail' => $thumb && isset( $media[ $thumb ] ) ? $media[ $thumb ]['uid'] : '',
				'media'     => $this->media_in( $post->post_content, $media ),
				'terms'     => $this->terms( $post ),
				'meta'      => $meta,
				'excerpt'   => $post->post_excerpt,
				'content'   => $post->post_content,
			);

			$by_type[ $post->post_type ][] = $item;
		}

		foreach ( $by_type as $type => $items ) {
			$this->sync_folder( $type, $items );
		}
	}

	/** Blog posts: category and tag names (made on the server when missing). */
	private function terms( $post ) {
		if ( 'post' !== $post->post_type ) {
			return (object) array();
		}

		$terms = array();

		foreach ( array( 'category', 'post_tag' ) as $taxonomy ) {
			$names = wp_get_post_terms( $post->ID, $taxonomy, array( 'fields' => 'names' ) );

			if ( ! is_wp_error( $names ) && $names ) {
				$terms[ $taxonomy ] = $names;
			}
		}

		return (object) $terms;
	}

	/** { attachment id here: uid } for the images the content's image blocks use. */
	private function media_in( $content, array $media ) {
		$ids = array();

		if ( preg_match_all( '/\bwp-image-(\d+)\b/', $content, $found ) ) {
			$ids = array_merge( $ids, $found[1] );
		}

		if ( preg_match_all( '#<!-- wp:(?:image|cover|media-text) (\{.*?\}) /?-->#s', $content, $blocks ) ) {
			foreach ( $blocks[1] as $json ) {
				if ( preg_match_all( '/"(?:id|mediaId)":(\d+)/', $json, $found ) ) {
					$ids = array_merge( $ids, $found[1] );
				}
			}
		}

		$map = array();
		$ids = array_unique( array_map( 'intval', $ids ) );
		sort( $ids );

		foreach ( $ids as $id ) {
			if ( isset( $media[ $id ] ) ) {
				$map[ (string) $id ] = $media[ $id ]['uid'];
			}
		}

		return (object) $map;
	}

	/** Writes one file per entry into a folder and removes files of entries that are gone. */
	private function sync_folder( $folder, array $entries ) {
		$dir  = self::dir() . '/' . sanitize_key( $folder );
		$keep = array();

		wp_mkdir_p( $dir );

		foreach ( $entries as $entry ) {
			$name          = sanitize_key( $entry['uid'] ) . '.php';
			$keep[ $name ] = true;
			$this->write( $dir . '/' . $name, self::GUARD . $this->json( $entry ) );
		}

		foreach ( glob( $dir . '/*.php' ) ? glob( $dir . '/*.php' ) : array() as $file ) {
			if ( ! isset( $keep[ basename( $file ) ] ) ) {
				wp_delete_file( $file );
			}
		}

		// An empty folder means nothing to Git; remove it.
		if ( ! $keep ) {
			@rmdir( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	/** Path -> { label, title } for every content file there is (for the Deploy list). */
	public function labels() {
		$labels = array();
		$dir    = self::dir();
		$names  = array(
			'media' => 'Image',
			'page'  => 'Page',
			'post'  => 'Post',
		);

		// Content hub types by their singular name ("Car").
		foreach ( glob( WP_CONTENT_DIR . '/plugins/desk-runtime/schema/post-types/*.json' ) ? glob( WP_CONTENT_DIR . '/plugins/desk-runtime/schema/post-types/*.json' ) : array() as $file ) {
			$data = json_decode( (string) file_get_contents( $file ), true );

			if ( is_array( $data ) && ! empty( $data['slug'] ) ) {
				$names[ $data['slug'] ] = (string) ( $data['singular'] ?? $data['slug'] );
			}
		}

		foreach ( glob( $dir . '/*/*.php' ) ? glob( $dir . '/*/*.php' ) : array() as $file ) {
			$data = self::read( $file );
			$type = basename( dirname( $file ) );

			$labels[ self::DIR . '/' . $type . '/' . basename( $file ) ] = array(
				'label' => $names[ $type ] ?? ucfirst( $type ),
				'title' => 'media' === $type ? (string) ( $data['file'] ?? '' ) : (string) ( $data['title'] ?? '' ),
			);
		}

		return $labels;
	}

	/** Reads one content file (null when it is not one). */
	public static function read( $file ) {
		$text = is_file( $file ) ? (string) file_get_contents( $file ) : '';

		if ( 0 !== strpos( $text, self::GUARD ) ) {
			return null;
		}

		$data = json_decode( substr( $text, strlen( self::GUARD ) ), true );
		return is_array( $data ) ? $data : null;
	}

	private function json( $data ) {
		return wp_json_encode( $data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n";
	}

	/** Writes only when the text changed. */
	private function write( $file, $text ) {
		if ( ! is_file( $file ) || file_get_contents( $file ) !== $text ) {
			file_put_contents( $file, $text );
		}
	}
}
