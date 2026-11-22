<?php
/**
 * Content hub > Media: every image in the Media Library, with what it weighs before and after
 * WebP, the sizes WordPress made, its alt text, and where it is used. The conversion itself is the
 * Runtime plugin's (Desk_Images), so the live site converts its own uploads; Studio shows it and
 * starts it here.
 *
 * REST: GET media; POST media/convert { ids, again }; POST media/alt { id, alt };
 *       POST media/delete { ids } (unused ones only); POST media/quality { quality };
 *       POST media/rename { id, name, skip } (all its files, and every place that points at them);
 *       POST media/move { skip } (older uploads into uploads/desk/, a batch per request).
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
			'/media/(?P<action>convert|alt|delete|quality|rename|move)',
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
			'toMove'     => count( $this->outside_desk() ),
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

			case 'rename':
				return $this->rename( $id, (string) $request['name'], array_map( 'strval', (array) $request['skip'] ) );

			case 'move':
				return $this->move( array_map( 'strval', (array) $request['skip'] ) );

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

	/**
	 * Renames an image: every file it has (the served file, its sizes, the kept original) gets the
	 * new name, and every place that points at those files is rewritten: the theme's templates,
	 * parts, components (HTML and JSON), SCSS and theme.json, post content and field values.
	 * Refused while one of those theme files has unsaved changes in Studio ($skip).
	 *
	 * @return array|WP_Error { image, files: [theme files changed], posts: n }
	 */
	private function rename( $id, $name, array $skip ) {
		if ( ! $this->is_image( $id ) ) {
			return new WP_Error( 'desk_studio_media', 'No such image.', array( 'status' => 404 ) );
		}

		$title    = trim( preg_replace( '/\.[a-z0-9]{2,5}$/i', '', $name ) );
		$stem_new = sanitize_title( $title );

		if ( '' === $stem_new ) {
			return new WP_Error( 'desk_studio_media', 'Type a name with letters or numbers.', array( 'status' => 400 ) );
		}

		$meta     = wp_get_attachment_metadata( $id );
		$meta     = is_array( $meta ) ? $meta : array();
		$attached = (string) get_post_meta( $id, '_wp_attached_file', true );
		$rel_dir  = dirname( $attached );
		$rel_dir  = '.' === $rel_dir ? '' : $rel_dir . '/';
		$base     = trailingslashit( wp_upload_dir()['basedir'] ) . $rel_dir;

		// Every file of the image, by name.
		$names = array( wp_basename( $attached ) );

		if ( ! empty( $meta['original_image'] ) ) {
			$names[] = $meta['original_image'];
		}

		foreach ( $meta['sizes'] ?? array() as $size ) {
			if ( ! empty( $size['file'] ) ) {
				$names[] = $size['file'];
			}
		}

		$names = array_values( array_unique( $names ) );

		// The shared start of the names: the original's stem without WordPress's "-scaled".
		$stem_old = preg_replace( '/-scaled$/', '', pathinfo( $meta['original_image'] ?? wp_basename( $attached ), PATHINFO_FILENAME ) );

		foreach ( $names as $file ) {
			if ( 0 !== strpos( $file, $stem_old ) ) {
				return new WP_Error( 'desk_studio_media', 'Its files do not share one name (' . $file . '), so Studio leaves it alone.', array( 'status' => 409 ) );
			}
		}

		if ( $stem_new === $stem_old ) {
			wp_update_post(
				array(
					'ID'         => $id,
					'post_title' => $title,
				)
			);

			return array(
				'image' => $this->describe( $id, $this->usage( array( $id ) )[ $id ] ?? array() ),
				'files' => array(),
				'posts' => 0,
			);
		}

		// A free name: "photo", else "photo-2", "photo-3"...
		$stem = $stem_new;

		for ( $n = 2; $this->taken( $base, $names, $stem_old, $stem ); $n++ ) {
			$stem = $stem_new . '-' . $n;
		}

		$map = array();

		foreach ( $names as $file ) {
			$map[ $file ] = $stem . substr( $file, strlen( $stem_old ) );
		}

		// Theme files that point at these files: refused while one has unsaved changes.
		$theme_files = $this->theme_files_with( $this->address_pairs( $rel_dir, $map ) );
		$blocked     = array_values( array_intersect( array_keys( $theme_files ), $skip ) );

		if ( $blocked ) {
			return new WP_Error( 'desk_studio_media', 'Save these first (they use this image): ' . implode( ', ', $blocked ), array( 'status' => 409 ) );
		}

		// Rename on disk; undo the ones done if one fails.
		$done = array();

		foreach ( $map as $old => $new ) {
			if ( is_file( $base . $old ) ) {
				if ( ! @rename( $base . $old, $base . $new ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
					foreach ( $done as $undo_old => $undo_new ) {
						@rename( $base . $undo_new, $base . $undo_old ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
					}

					return new WP_Error( 'desk_studio_media', 'Could not rename ' . $old . ' (is it open somewhere?).', array( 'status' => 500 ) );
				}

				$done[ $old ] = $new;
			}
		}

		update_post_meta( $id, '_wp_attached_file', $rel_dir . $map[ wp_basename( $attached ) ] );

		if ( isset( $meta['file'] ) && isset( $map[ wp_basename( $meta['file'] ) ] ) ) {
			$meta['file'] = $rel_dir . $map[ wp_basename( $meta['file'] ) ];
		}

		if ( ! empty( $meta['original_image'] ) ) {
			$meta['original_image'] = $map[ $meta['original_image'] ];
		}

		foreach ( $meta['sizes'] ?? array() as $key => $size ) {
			if ( ! empty( $size['file'] ) ) {
				$meta['sizes'][ $key ]['file'] = $map[ $size['file'] ];
			}
		}

		wp_update_attachment_metadata( $id, $meta );
		wp_update_post(
			array(
				'ID'         => $id,
				'post_title' => $title,
				'post_name'  => $stem,
				'guid'       => trailingslashit( wp_upload_dir()['baseurl'] ) . $rel_dir . $map[ wp_basename( $attached ) ],
			)
		);

		// Every place that points at the old files.
		$pairs = $this->address_pairs( $rel_dir, $map );

		foreach ( $theme_files as $rel => $text ) {
			file_put_contents( WP_CONTENT_DIR . '/' . $rel, strtr( $text, $pairs ) );
		}

		$posts = $this->rewrite_database( $pairs );

		return array(
			'image' => $this->describe( $id, $this->usage( array( $id ) )[ $id ] ?? array() ),
			'files' => array_keys( $theme_files ),
			'posts' => $posts,
		);
	}

	/** Would renaming to $stem overwrite a file that is not this image's? */
	private function taken( $base, array $names, $stem_old, $stem ) {
		foreach ( $names as $file ) {
			if ( is_file( $base . $stem . substr( $file, strlen( $stem_old ) ) ) ) {
				return true;
			}
		}

		return false;
	}

	/** "2026/11/old.webp" -> "2026/11/new.webp", also as written inside block attributes (\/). */
	private function address_pairs( $rel_dir, array $map ) {
		$pairs = array();

		foreach ( $map as $old => $new ) {
			$pairs[ $rel_dir . $old ] = $rel_dir . $new;
			$pairs[ str_replace( '/', '\/', $rel_dir . $old ) ] = str_replace( '/', '\/', $rel_dir . $new );
		}

		return $pairs;
	}

	/** Theme files (relative to wp-content) that contain one of the old addresses: path -> text. */
	private function theme_files_with( array $pairs ) {
		$theme = WP_CONTENT_DIR . '/' . self::THEME;
		$found = array();
		$paths = array_merge(
			glob( $theme . '/{templates,parts,components}/*.{html,json}', GLOB_BRACE ) ?: array(),
			glob( $theme . '/styles/*.scss' ) ?: array(),
			glob( $theme . '/styles/components/*.scss' ) ?: array(),
			array( $theme . '/theme.json' )
		);

		foreach ( $paths as $path ) {
			$text = is_file( $path ) ? (string) file_get_contents( $path ) : '';

			foreach ( array_keys( $pairs ) as $old ) {
				if ( '' !== $text && false !== strpos( $text, $old ) ) {
					$found[ substr( $path, strlen( WP_CONTENT_DIR ) + 1 ) ] = $text;
					break;
				}
			}
		}

		return $found;
	}

	/** Post content and field values that point at the old files. Returns how many posts changed. */
	private function rewrite_database( array $pairs ) {
		global $wpdb;

		$changed = array();

		foreach ( array_keys( $pairs ) as $old ) {
			$like = '%' . $wpdb->esc_like( $old ) . '%';
			$rows = $wpdb->get_results( $wpdb->prepare( "SELECT ID, post_content FROM {$wpdb->posts} WHERE post_type NOT IN ('revision','attachment') AND post_content LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery

			foreach ( $rows as $row ) {
				$wpdb->update( $wpdb->posts, array( 'post_content' => strtr( $row->post_content, $pairs ) ), array( 'ID' => $row->ID ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
				clean_post_cache( $row->ID );
				$changed[ $row->ID ] = true;
			}

			// Field values (keys without a leading underscore), plain strings only.
			$metas = $wpdb->get_results( $wpdb->prepare( "SELECT meta_id, post_id, meta_value FROM {$wpdb->postmeta} WHERE LEFT(meta_key, 1) <> '_' AND meta_value LIKE %s", $like ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery

			foreach ( $metas as $meta ) {
				if ( ! is_serialized( $meta->meta_value ) ) {
					$wpdb->update( $wpdb->postmeta, array( 'meta_value' => strtr( $meta->meta_value, $pairs ) ), array( 'meta_id' => $meta->meta_id ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
					wp_cache_delete( $meta->post_id, 'post_meta' );
					$changed[ $meta->post_id ] = true;
				}
			}
		}

		return count( $changed );
	}

	// ---- Move into uploads/desk/ ----

	const MOVE_BATCH = 20;

	/** Media Library entries (any kind) whose files are not in uploads/desk/ yet. */
	private function outside_desk() {
		global $wpdb;

		$prefix = Desk_Studio_Upload_Folder::FOLDER . '/';

		return array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_wp_attached_file' AND meta_value NOT LIKE %s", $wpdb->esc_like( $prefix ) . '%' ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
	}

	/**
	 * Moves older uploads (uploads/2026/11/...) into uploads/desk/2026/11/..., a batch per request:
	 * every file of each entry (served file, sizes, kept original), its metadata, and every place
	 * that points at them (theme files, post content, field values). Studio's deploys then only
	 * write into uploads/desk/, never into the folders WordPress uses on a server.
	 *
	 * @return array|WP_Error { moved, left, files: [theme files changed], posts, failed: [ { id, reason } ] }
	 */
	private function move( array $skip ) {
		set_time_limit( 120 );

		$ids    = array_slice( $this->outside_desk(), 0, self::MOVE_BATCH );
		$base   = trailingslashit( wp_upload_dir()['basedir'] );
		$plan   = array();
		$failed = array();

		foreach ( $ids as $id ) {
			$attached = (string) get_post_meta( $id, '_wp_attached_file', true );
			$meta     = wp_get_attachment_metadata( $id );
			$meta     = is_array( $meta ) ? $meta : array();
			$rel_dir  = dirname( $attached );
			$rel_dir  = '.' === $rel_dir ? '' : $rel_dir . '/';
			$names    = array( wp_basename( $attached ) );

			if ( ! empty( $meta['original_image'] ) ) {
				$names[] = $meta['original_image'];
			}

			foreach ( $meta['sizes'] ?? array() as $size ) {
				if ( ! empty( $size['file'] ) ) {
					$names[] = $size['file'];
				}
			}

			$plan[ $id ] = array(
				'attached' => $attached,
				'meta'     => $meta,
				'from'     => $rel_dir,
				'to'       => Desk_Studio_Upload_Folder::FOLDER . '/' . $rel_dir,
				'names'    => array_values( array_unique( $names ) ),
			);
		}

		// Old address -> new, plain and as written inside block attributes (\/).
		$pairs = array();

		foreach ( $plan as $item ) {
			foreach ( $item['names'] as $name ) {
				$old = 'uploads/' . $item['from'] . $name;
				$new = 'uploads/' . $item['to'] . $name;

				$pairs[ $old ] = $new;
				$pairs[ str_replace( '/', '\/', $old ) ] = str_replace( '/', '\/', $new );
			}
		}

		$theme_files = $pairs ? $this->theme_files_with( $pairs ) : array();
		$blocked     = array_values( array_intersect( array_keys( $theme_files ), $skip ) );

		if ( $blocked ) {
			return new WP_Error( 'desk_studio_media', 'Save these first (they use images being moved): ' . implode( ', ', $blocked ), array( 'status' => 409 ) );
		}

		foreach ( $plan as $id => $item ) {
			$target = $base . $item['to'];

			if ( ! wp_mkdir_p( $target ) ) {
				$failed[] = array( 'id' => $id, 'reason' => 'could not make ' . $item['to'] );
				continue;
			}

			$done = array();
			$ok   = true;

			foreach ( $item['names'] as $name ) {
				$from = $base . $item['from'] . $name;

				if ( ! is_file( $from ) ) {
					continue; // A size that was never made, or already gone.
				}

				if ( is_file( $target . $name ) || ! @rename( $from, $target . $name ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
					$ok = false;
					break;
				}

				$done[] = $name;
			}

			if ( ! $ok ) {
				foreach ( $done as $name ) {
					@rename( $target . $name, $base . $item['from'] . $name ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
				}

				$failed[] = array( 'id' => $id, 'reason' => 'could not move ' . $item['attached'] . ' (open somewhere, or a file of that name is already there)' );
				continue;
			}

			$meta = $item['meta'];

			if ( ! empty( $meta['file'] ) ) {
				$meta['file'] = $item['to'] . wp_basename( $meta['file'] );
				wp_update_attachment_metadata( $id, $meta );
			}

			update_post_meta( $id, '_wp_attached_file', $item['to'] . wp_basename( $item['attached'] ) );
			wp_update_post(
				array(
					'ID'   => $id,
					'guid' => trailingslashit( wp_upload_dir()['baseurl'] ) . $item['to'] . wp_basename( $item['attached'] ),
				)
			);
		}

		// Failed entries keep their old addresses.
		foreach ( $failed as $fail ) {
			foreach ( $plan[ $fail['id'] ]['names'] as $name ) {
				$old = 'uploads/' . $plan[ $fail['id'] ]['from'] . $name;
				unset( $pairs[ $old ], $pairs[ str_replace( '/', '\/', $old ) ] );
			}
		}

		$changed = array();

		foreach ( $theme_files as $rel => $text ) {
			$new = strtr( $text, $pairs );

			if ( $new !== $text ) {
				file_put_contents( WP_CONTENT_DIR . '/' . $rel, $new );
				$changed[] = $rel;
			}
		}

		$posts = $pairs ? $this->rewrite_database( $pairs ) : 0;
		$left  = count( $this->outside_desk() );

		if ( ! $left ) {
			( new Desk_Studio_Upload_Folder() )->update_gitignore();
		}

		return array(
			'moved'  => count( $plan ) - count( $failed ),
			'left'   => $left,
			'files'  => $changed,
			'posts'  => $posts,
			'failed' => $failed,
		);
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
