<?php
/**
 * Reads the content that Desk Studio deploys as files (wp-content/desk-content/) into this
 * site's WordPress. Runs once after each deploy: the first request that sees a new
 * plugins/desk-runtime/deploy.json id imports, then remembers that id.
 *
 * - Each file is one page, post, Content hub item or Media Library entry from the laptop, with
 *   a hidden id (_desk_uid). The post here with that id is updated; with none, a post of the same
 *   type and address (slug) that has no hidden id is taken over (Runtime's empty About/Contact
 *   pages); else one is made. Posts, comments and form entries made here have no hidden id and
 *   are never touched. Nothing is deleted.
 * - Unchanged files are skipped (_desk_hash = md5 of the file).
 * - The laptop's addresses (home and uploads URL) become this site's; image block ids
 *   (wp-image-N, "id") become this site's attachment ids.
 * - Images: the files arrive in uploads/ with the deploy; this only makes their Media Library
 *   entries (with the laptop's sizes list). A file that is not here is skipped.
 * - On the laptop itself (the same home address as in site.php) nothing is imported.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Content_Import {

	const UID    = '_desk_uid';
	const HASH   = '_desk_hash';
	const OPTION = 'desk_content_imported';
	const LOCK   = 'desk_content_importing';
	const GUARD  = "<?php exit; ?>\n";

	const MEDIA_META = array( '_desk_webp_quality', '_desk_webp_kept', '_desk_webp_done' );

	private $loader;
	private $dir;
	private $from = array();

	public function __construct( Desk_Schema_Loader $loader ) {
		$this->loader = $loader;
		$this->dir    = WP_CONTENT_DIR . '/desk-content';
	}

	public function register() {
		// After post types and fields are registered (init, 10).
		add_action( 'init', array( $this, 'maybe_import' ), 30 );
	}

	public function maybe_import() {
		$mark = json_decode( (string) @file_get_contents( DESK_RUNTIME_DIR . 'deploy.json' ), true ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$id   = is_array( $mark ) ? (string) ( $mark['id'] ?? '' ) : '';

		if ( '' === $id || get_option( self::OPTION ) === $id || ! is_dir( $this->dir ) || get_transient( self::LOCK ) ) {
			return;
		}

		$site = $this->read( $this->dir . '/site.php' );

		// The laptop that wrote these files: its own posts are the source.
		if ( ! $site || untrailingslashit( (string) ( $site['home'] ?? '' ) ) === untrailingslashit( home_url() ) ) {
			update_option( self::OPTION, $id, false );
			return;
		}

		set_transient( self::LOCK, 1, 5 * MINUTE_IN_SECONDS );
		update_option( self::OPTION, $id, false );

		$this->from = $site;
		$this->import();

		delete_transient( self::LOCK );
	}

	public function import() {
		if ( function_exists( 'set_time_limit' ) ) {
			set_time_limit( 300 );
		}

		// A visitor's request may run this: no user, so WordPress would filter the content
		// (kses) as if a guest wrote it. The files come from the site owner's own deploy.
		$filtered = false !== has_filter( 'content_save_pre', 'wp_filter_post_kses' );

		kses_remove_filters();

		$log = array();

		foreach ( glob( $this->dir . '/media/*.php' ) ? glob( $this->dir . '/media/*.php' ) : array() as $file ) {
			$item = $this->read( $file );

			if ( $item && $this->changed( $item['uid'] ?? '', 'attachment', $file ) ) {
				$log[] = $this->save_media( $item, md5_file( $file ) );
			}
		}

		$types = $this->types();
		$saved = array();

		// Pages first (parents before children), then posts and items.
		foreach ( $types as $type ) {
			$files = glob( $this->dir . '/' . $type . '/*.php' );

			foreach ( $files ? $files : array() as $file ) {
				$item = $this->read( $file );

				if ( ! $item || ( $item['type'] ?? '' ) !== $type || ! $this->changed( $item['uid'] ?? '', $type, $file ) ) {
					continue;
				}

				$result = $this->save_item( $item, md5_file( $file ) );
				$log[]  = $result;

				if ( ! is_wp_error( $result ) ) {
					$saved[] = array( $result, $item );
				}
			}
		}

		// Parents now that every page exists.
		foreach ( $saved as list( $id, $item ) ) {
			if ( ! empty( $item['parent'] ) ) {
				$parent = $this->find( sanitize_key( $item['parent'] ), $item['type'] );

				if ( $parent && (int) wp_get_post_parent_id( $id ) !== $parent ) {
					wp_update_post(
						array(
							'ID'          => $id,
							'post_parent' => $parent,
						)
					);
				}
			}
		}

		if ( $filtered ) {
			kses_init_filters();
		}

		foreach ( $log as $entry ) {
			if ( is_wp_error( $entry ) ) {
				error_log( 'Desk Runtime content import: ' . $entry->get_error_message() ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions
			}
		}
	}

	/** Pages, blog posts and the post types in schema/post-types, in that order. */
	private function types() {
		$types = array( 'page', 'post' );

		foreach ( $this->loader->load( 'post-types' ) as $type ) {
			if ( ! empty( $type['slug'] ) && post_type_exists( $type['slug'] ) ) {
				$types[] = sanitize_key( $type['slug'] );
			}
		}

		return $types;
	}

	private function read( $file ) {
		$text = is_file( $file ) ? (string) file_get_contents( $file ) : '';

		if ( 0 !== strpos( $text, self::GUARD ) ) {
			return null;
		}

		$data = json_decode( substr( $text, strlen( self::GUARD ) ), true );
		return is_array( $data ) ? $data : null;
	}

	/** False when the post here already holds exactly this file. */
	private function changed( $uid, $type, $file ) {
		$id = $this->find( sanitize_key( $uid ), $type );

		return ! $id || get_post_meta( $id, self::HASH, true ) !== md5_file( $file );
	}

	// ---- Images ----

	private function save_media( array $item, $hash ) {
		$uid  = sanitize_key( $item['uid'] ?? '' );
		$file = $this->clean_file( $item['file'] ?? '' );
		$base = wp_upload_dir();

		if ( ! $uid || ! $file ) {
			return new WP_Error( 'desk_import', 'An image entry without a file.' );
		}

		if ( ! is_file( $base['basedir'] . '/' . $file ) ) {
			return new WP_Error( 'desk_import', 'Image not on this server: ' . $file );
		}

		$data = array(
			'post_mime_type' => sanitize_mime_type( $item['mime'] ?? '' ),
			'post_title'     => (string) ( $item['title'] ?? '' ),
			'post_content'   => (string) ( $item['description'] ?? '' ),
			'post_excerpt'   => (string) ( $item['caption'] ?? '' ),
			'post_status'    => 'inherit',
			'post_author'    => $this->author(),
			'guid'           => $base['baseurl'] . '/' . $file,
		);

		$id = $this->find( $uid, 'attachment' );

		if ( $id ) {
			$data['ID'] = $id;
			$id         = wp_update_post( wp_slash( $data ), true );
		} else {
			if ( ! empty( $item['date'] ) ) {
				$data['post_date'] = (string) $item['date'];
			}

			$id = wp_insert_attachment( wp_slash( $data ), $base['basedir'] . '/' . $file, 0, true );
		}

		if ( is_wp_error( $id ) ) {
			return $id;
		}

		update_post_meta( $id, '_wp_attached_file', $file );

		if ( isset( $item['metadata'] ) && is_array( $item['metadata'] ) ) {
			wp_update_attachment_metadata( $id, $item['metadata'] );
		}

		update_post_meta( $id, '_wp_attachment_image_alt', sanitize_text_field( $item['alt'] ?? '' ) );

		foreach ( self::MEDIA_META as $key ) {
			if ( isset( $item['meta'][ $key ] ) && '' !== $item['meta'][ $key ] ) {
				update_post_meta( $id, $key, sanitize_text_field( (string) $item['meta'][ $key ] ) );
			} else {
				delete_post_meta( $id, $key );
			}
		}

		update_post_meta( $id, self::UID, $uid );
		update_post_meta( $id, self::HASH, $hash );

		return $id;
	}

	// ---- Pages, posts, items ----

	private function save_item( array $item, $hash ) {
		$uid      = sanitize_key( $item['uid'] ?? '' );
		$type     = sanitize_key( $item['type'] ?? '' );
		$statuses = array( 'publish', 'draft', 'pending', 'private', 'future' );
		$slug     = sanitize_title( $item['slug'] ?? '' );
		$id       = $this->find( $uid, $type );

		if ( ! $uid ) {
			return new WP_Error( 'desk_import', 'An item without a hidden id.' );
		}

		// Same type and address, made here without a hidden id (an empty About page): take it over.
		// Never a blog post: those are written on the server.
		if ( ! $id && $slug && 'post' !== $type ) {
			$existing = get_page_by_path( $slug, OBJECT, $type );

			if ( $existing && ! get_post_meta( $existing->ID, self::UID, true ) ) {
				$id = $existing->ID;
			}
		}

		$media = $this->media_ids( (array) ( $item['media'] ?? array() ) );
		$data  = array(
			'post_type'    => $type,
			'post_title'   => (string) ( $item['title'] ?? '' ),
			'post_name'    => $slug,
			'post_content' => $this->rewrite( (string) ( $item['content'] ?? '' ), $media ),
			'post_excerpt' => $this->rewrite( (string) ( $item['excerpt'] ?? '' ), array() ),
			'post_status'  => in_array( $item['status'] ?? '', $statuses, true ) ? $item['status'] : 'draft',
			'menu_order'   => (int) ( $item['order'] ?? 0 ),
		);

		if ( ! empty( $item['date'] ) ) {
			$data['post_date']     = (string) $item['date'];
			$data['post_date_gmt'] = get_gmt_from_date( $data['post_date'] );
		}

		if ( $id ) {
			$data['ID'] = $id;
			$id         = wp_update_post( wp_slash( $data ), true );
		} else {
			$data['post_author'] = $this->author();
			$id                  = wp_insert_post( wp_slash( $data ), true );
		}

		if ( is_wp_error( $id ) ) {
			return new WP_Error( 'desk_import', ( $item['title'] ?? $uid ) . ': ' . $id->get_error_message() );
		}

		foreach ( (array) ( $item['meta'] ?? array() ) as $key => $value ) {
			$key = (string) $key;

			if ( '' === $key || ( '_' === $key[0] && '_wp_page_template' !== $key ) ) {
				continue;
			}

			$value = is_string( $value ) ? $this->rewrite( $value, array() ) : $value;

			if ( '' === $value || null === $value ) {
				delete_post_meta( $id, $key );
			} else {
				update_post_meta( $id, $key, wp_slash( $value ) );
			}
		}

		foreach ( (array) ( $item['terms'] ?? array() ) as $taxonomy => $names ) {
			if ( taxonomy_exists( $taxonomy ) ) {
				wp_set_post_terms( $id, array_map( 'strval', (array) $names ), $taxonomy );
			}
		}

		$thumbnail = ! empty( $item['thumbnail'] ) ? $this->find( sanitize_key( $item['thumbnail'] ), 'attachment' ) : 0;

		if ( $thumbnail ) {
			set_post_thumbnail( $id, $thumbnail );
		} else {
			delete_post_thumbnail( $id );
		}

		update_post_meta( $id, self::UID, $uid );
		update_post_meta( $id, self::HASH, $hash );

		return $id;
	}

	/** The first administrator: owner of what the import makes. */
	private function author() {
		$ids = get_users(
			array(
				'role'    => 'administrator',
				'number'  => 1,
				'fields'  => 'ID',
				'orderby' => 'ID',
			)
		);

		return $ids ? (int) $ids[0] : 0;
	}

	/** The post here with this hidden id (any status, the bin included), or 0. */
	private function find( $uid, $type ) {
		if ( ! $uid ) {
			return 0;
		}

		$ids = get_posts(
			array(
				'post_type'        => $type,
				'post_status'      => array( 'publish', 'draft', 'pending', 'private', 'future', 'trash', 'inherit' ),
				'meta_key'         => self::UID, // phpcs:ignore WordPress.DB.SlowDBQuery
				'meta_value'       => $uid, // phpcs:ignore WordPress.DB.SlowDBQuery
				'fields'           => 'ids',
				'posts_per_page'   => 1,
				'suppress_filters' => true,
			)
		);

		return $ids ? (int) $ids[0] : 0;
	}

	/** { laptop attachment id: uid } -> { laptop id: this site's id } (only the ones found). */
	private function media_ids( array $pairs ) {
		$map = array();

		foreach ( $pairs as $old => $uid ) {
			$new = $this->find( sanitize_key( $uid ), 'attachment' );

			if ( $new && (int) $old > 0 ) {
				$map[ (int) $old ] = $new;
			}
		}

		return $map;
	}

	/** The laptop's addresses -> this site's; image block ids -> this site's attachment ids. */
	private function rewrite( $text, array $media ) {
		if ( '' === $text ) {
			return $text;
		}

		$pairs = array();

		// Uploads first: it is longer and starts with home.
		if ( ! empty( $this->from['uploads'] ) ) {
			$pairs[ untrailingslashit( $this->from['uploads'] ) ] = untrailingslashit( wp_upload_dir()['baseurl'] );
		}

		if ( ! empty( $this->from['home'] ) ) {
			$pairs[ untrailingslashit( $this->from['home'] ) ] = untrailingslashit( home_url() );
		}

		foreach ( $pairs as $old => $new ) {
			// Plain, and as it appears inside block attributes (JSON with escaped slashes).
			$text = str_replace( array( $old, str_replace( '/', '\/', $old ) ), array( $new, str_replace( '/', '\/', $new ) ), $text );
		}

		if ( ! $media ) {
			return $text;
		}

		$text = preg_replace_callback(
			'#<!-- wp:(image|cover|media-text) (\{.*?\}) (/)?-->#s',
			static function ( $match ) use ( $media ) {
				$json = preg_replace_callback(
					'/"(id|mediaId)":(\d+)/',
					static fn( $m ) => '"' . $m[1] . '":' . ( $media[ (int) $m[2] ] ?? $m[2] ),
					$match[2]
				);

				return '<!-- wp:' . $match[1] . ' ' . $json . ' ' . ( $match[3] ?? '' ) . '-->';
			},
			$text
		);

		return preg_replace_callback(
			'/\bwp-image-(\d+)\b/',
			static fn( $m ) => 'wp-image-' . ( $media[ (int) $m[1] ] ?? $m[1] ),
			$text
		);
	}

	private function clean_file( $file ) {
		$file = ltrim( str_replace( '\\', '/', (string) $file ), '/' );

		return ( '' === $file || false !== strpos( $file, '..' ) ) ? '' : $file;
	}
}
