<?php
/**
 * Content hub > Media: every image in the Media Library, with what it weighs before and after
 * WebP, the sizes WordPress made, its alt text, and where it is used. The conversion itself is the
 * Runtime plugin's (Desk_Images), so the live site converts its own uploads; Studio shows it and
 * starts it here.
 *
 * REST: GET media; POST media/convert { ids, again }; POST media/alt { id, alt };
 *       POST media/delete { ids } (unused ones only); POST media/quality { quality }.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Media {

	const LIMIT = 300;
	const THEME = 'themes/desk-theme';

	private $site_settings;

	public function __construct( Desk_Studio_Site_Settings $site_settings ) {
		$this->site_settings = $site_settings;
	}

	public function routes() {
		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/media',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'list_all' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/media/(?P<action>convert|alt|delete|quality)',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'action' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);
	}

	/**
	 * { images: [...], quality, canConvert }
	 */
	public function list_all() {
		$ids = get_posts(
			array(
				'post_type'      => 'attachment',
				'post_status'    => 'inherit',
				'post_mime_type' => 'image',
				'posts_per_page' => self::LIMIT,
				'orderby'        => 'date',
				'order'          => 'DESC',
				'fields'         => 'ids',
			)
		);

		$usage  = $this->usage( $ids );
		$images = array_map( fn( $id ) => $this->describe( $id, $usage[ $id ] ?? array() ), $ids );

		return array(
			'images'     => array_values( array_filter( $images ) ),
			'quality'    => (int) $this->site_settings->read()['imageQuality'],
			'canConvert' => class_exists( 'Desk_Images' ) && wp_image_editor_supports( array( 'mime_type' => 'image/webp' ) ),
		);
	}

	public function action( WP_REST_Request $request ) {
		$id = (int) $request['id'];

		switch ( $request['action'] ) {
			case 'convert':
				return $this->convert( array_map( 'intval', (array) $request['ids'] ), (bool) $request['again'] );

			case 'alt':
				if ( ! $this->is_image( $id ) ) {
					return new WP_Error( 'desk_studio_media', 'No such image.', array( 'status' => 404 ) );
				}

				update_post_meta( $id, '_wp_attachment_image_alt', sanitize_text_field( (string) $request['alt'] ) );
				return array( 'alt' => get_post_meta( $id, '_wp_attachment_image_alt', true ) );

			case 'delete':
				return $this->delete( $request['ids'] ? array_map( 'intval', (array) $request['ids'] ) : array( $id ) );

			case 'quality':
				$saved = $this->site_settings->save( array( 'imageQuality' => (int) $request['quality'] ) );
				return is_wp_error( $saved ) ? $saved : array( 'quality' => (int) $saved['imageQuality'] );
		}

		return new WP_Error( 'desk_studio_media', 'Unknown action.', array( 'status' => 400 ) );
	}

	/**
	 * Converts these images (at most 10 per request: Local's PHP is slow). again: make WebP ones
	 * once more from their original, e.g. after a quality change.
	 */
	private function convert( array $ids, $again ) {
		if ( ! class_exists( 'Desk_Images' ) ) {
			return new WP_Error( 'desk_studio_media', 'The Runtime plugin (0.8 or newer) is needed to convert images.', array( 'status' => 400 ) );
		}

		$images = new Desk_Images();
		$done   = array();

		foreach ( array_slice( array_filter( $ids, array( $this, 'is_image' ) ), 0, 10 ) as $id ) {
			$done[ $id ] = $images->convert( $id, $again );
			update_post_meta( $id, Desk_Images::FLAG, 1 );
		}

		$usage = $this->usage( array_keys( $done ) );

		return array(
			'converted' => $done,
			'images'    => array_values( array_filter( array_map( fn( $id ) => $this->describe( $id, $usage[ $id ] ?? array() ), array_keys( $done ) ) ) ),
		);
	}

	/**
	 * Deletes the unused images among these (with all their files). Used ones are kept, never
	 * deleted: { deleted: [ids], kept: [ { id, reason } ] }.
	 */
	private function delete( array $ids ) {
		$ids   = array_values( array_filter( array_unique( $ids ), array( $this, 'is_image' ) ) );
		$usage = $this->usage( $ids );
		$done  = array(
			'deleted' => array(),
			'kept'    => array(),
		);

		foreach ( $ids as $id ) {
			if ( ! empty( $usage[ $id ] ) ) {
				$done['kept'][] = array(
					'id'     => $id,
					'reason' => 'used: ' . implode( ', ', array_map( fn( $place ) => $place['kind'] . ' ' . $place['label'], $usage[ $id ] ) ),
				);
				continue;
			}

			if ( wp_delete_attachment( $id, true ) ) {
				$done['deleted'][] = $id;
			} else {
				$done['kept'][] = array(
					'id'     => $id,
					'reason' => 'WordPress could not delete it',
				);
			}
		}

		return $done;
	}

	private function is_image( $id ) {
		return $id > 0 && 'attachment' === get_post_type( $id ) && wp_attachment_is_image( $id );
	}

	/**
	 * One image: { id, title, file, url, thumb, mime, width, height, alt, served, original,
	 * originalMime, converted, sizes: [ { name, width, height, bytes, mime } ], used: [ { kind, label } ], edit }.
	 */
	private function describe( $id, array $used ) {
		$file = get_attached_file( $id );

		if ( ! $file || ! is_file( $file ) ) {
			return null;
		}

		$meta     = wp_get_attachment_metadata( $id );
		$meta     = is_array( $meta ) ? $meta : array();
		$dir      = trailingslashit( dirname( $file ) );
		$original = wp_get_original_image_path( $id );
		$original = $original && is_file( $original ) ? $original : $file;
		$thumb    = wp_get_attachment_image_src( $id, 'medium' );
		$mime     = (string) get_post_mime_type( $id );
		$sizes    = array();

		foreach ( ( $meta['sizes'] ?? array() ) as $name => $size ) {
			$path = $dir . ( $size['file'] ?? '' );

			if ( ! empty( $size['file'] ) && is_file( $path ) ) {
				$sizes[] = array(
					'name'   => $name,
					'width'  => (int) $size['width'],
					'height' => (int) $size['height'],
					'bytes'  => (int) filesize( $path ),
					'mime'   => (string) ( $size['mime-type'] ?? '' ),
				);
			}
		}

		usort( $sizes, fn( $a, $b ) => $a['width'] - $b['width'] );

		$served = wp_check_filetype( $file );

		return array(
			'id'           => $id,
			'title'        => get_the_title( $id ),
			'file'         => wp_basename( $file ),
			'url'          => wp_get_attachment_url( $id ),
			'thumb'        => $thumb ? $thumb[0] : wp_get_attachment_url( $id ),
			'mime'         => (string) ( $served['type'] ?: $mime ),
			'width'        => (int) ( $meta['width'] ?? 0 ),
			'height'       => (int) ( $meta['height'] ?? 0 ),
			'alt'          => (string) get_post_meta( $id, '_wp_attachment_image_alt', true ),
			'served'       => (int) filesize( $file ),
			'original'     => (int) filesize( $original ),
			'originalFile' => wp_basename( $original ),
			'converted'    => 'webp' === strtolower( pathinfo( $file, PATHINFO_EXTENSION ) ) && $original !== $file,
			'webp'         => 'webp' === strtolower( pathinfo( $file, PATHINFO_EXTENSION ) ),
			// The WebP quality it was made at (0 = unknown, e.g. uploaded as WebP).
			'quality'      => (int) get_post_meta( $id, '_desk_webp_quality', true ),
			// Kept as its original on purpose: the WebP came out bigger (flat graphics).
			'kept'         => (bool) get_post_meta( $id, '_desk_webp_kept', true ),
			'sizes'        => $sizes,
			'used'         => $used,
			'edit'         => admin_url( 'post.php?post=' . $id . '&action=edit' ),
			'date'         => get_the_date( 'M j, Y', $id ),
		);
	}

	/**
	 * Where each image is used: id => [ { kind, label } ]. One pass over the theme's markup, one
	 * query for post content, one for featured images, one for field values (image URLs).
	 */
	private function usage( array $ids ) {
		$wanted = array_flip( $ids );
		$found  = array();
		$add    = function ( $id, $kind, $label ) use ( &$found, $wanted ) {
			if ( isset( $wanted[ $id ] ) ) {
				$found[ $id ][ $kind . ':' . $label ] = array(
					'kind'  => $kind,
					'label' => $label,
				);
			}
		};

		// Theme markup: Image blocks keep the id ("id":8, wp-image-8).
		$groups = array(
			'templates'  => 'Template',
			'parts'      => 'Part',
			'components' => 'Component',
		);

		foreach ( $groups as $folder => $kind ) {
			foreach ( glob( WP_CONTENT_DIR . '/' . self::THEME . '/' . $folder . '/*.html' ) ?: array() as $path ) {
				if ( preg_match_all( '/wp-image-(\d+)\b/', (string) file_get_contents( $path ), $matches ) ) {
					foreach ( array_unique( $matches[1] ) as $id ) {
						$add( (int) $id, $kind, ucwords( str_replace( '-', ' ', basename( $path, '.html' ) ) ) );
					}
				}
			}
		}

		global $wpdb;

		// Post content (pages and posts written in Gutenberg).
		$rows = $wpdb->get_results( "SELECT ID, post_title, post_type, post_content FROM {$wpdb->posts} WHERE post_status IN ('publish','draft','private','future','pending') AND post_type NOT IN ('revision','attachment','nav_menu_item') AND post_content LIKE '%wp-image-%'" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery

		foreach ( $rows as $row ) {
			if ( preg_match_all( '/wp-image-(\d+)\b/', $row->post_content, $matches ) ) {
				foreach ( array_unique( $matches[1] ) as $id ) {
					$add( (int) $id, ucfirst( $row->post_type ), $row->post_title ?: '(no title)' );
				}
			}
		}

		// Featured images.
		$rows = $wpdb->get_results( "SELECT p.post_title, p.post_type, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_thumbnail_id' AND p.post_status IN ('publish','draft','private','future','pending')" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery

		foreach ( $rows as $row ) {
			$add( (int) $row->meta_value, 'Featured image', ( $row->post_title ?: '(no title)' ) . ' (' . $row->post_type . ')' );
		}

		// Field values: image fields store the image's address.
		$stems = array();

		foreach ( $ids as $id ) {
			$path = wp_get_original_image_path( $id ) ?: get_attached_file( $id );

			if ( $path ) {
				$stems[ $id ] = pathinfo( $path, PATHINFO_FILENAME );
			}
		}

		if ( $stems ) {
			$rows = $wpdb->get_results( "SELECT p.post_title, m.meta_key, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key NOT LIKE '\\_%' AND m.meta_value LIKE '%/uploads/%' AND p.post_status IN ('publish','draft','private','future','pending')" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery

			foreach ( $rows as $row ) {
				foreach ( $stems as $id => $stem ) {
					if ( false !== strpos( $row->meta_value, '/' . $stem . '.' ) || false !== strpos( $row->meta_value, '/' . $stem . '-' ) ) {
						$add( $id, 'Field', ( $row->post_title ?: '(no title)' ) . ' › ' . $row->meta_key );
					}
				}
			}
		}

		return array_map( 'array_values', $found );
	}
}
