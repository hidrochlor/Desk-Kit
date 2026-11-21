<?php
/**
 * Content hub: post types and their fields, kept as JSON in the Runtime plugin's schema folder
 * (so they deploy). The Runtime plugin registers them on every site.
 *
 * - schema/post-types/{slug}.json: { slug, singular, plural, icon, supports, has_archive }
 * - schema/fields/{slug}.json:     { post_type, fields: [ { key, label, type, help, default,
 *                                    required, maxLength, min, max, choices, width } ] }
 *
 * Making a type also makes its templates (single, and archive when it has one). The slug of a type
 * and the key of a field are fixed once saved: posts and saved values are stored under them.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Content_Types {

	const DIR = 'plugins/desk-runtime/schema';

	/** Names WordPress (or common plugins) already use for post types. */
	const RESERVED = array( 'post', 'page', 'attachment', 'revision', 'nav_menu_item', 'custom_css', 'customize_changeset', 'oembed_cache', 'user_request', 'wp_block', 'wp_template', 'wp_template_part', 'wp_global_styles', 'wp_navigation', 'wp_font_family', 'wp_font_face', 'action', 'author', 'order', 'theme', 'type', 'search', 'feed', 'embed', 'blog' );

	const SUPPORTS = array( 'title', 'editor', 'thumbnail', 'excerpt', 'revisions', 'author', 'page-attributes' );

	const FIELD_TYPES = array( 'text', 'textarea', 'number', 'url', 'email', 'image', 'select', 'toggle', 'date' );

	private $templates;

	public function __construct( Desk_Studio_Templates $templates ) {
		$this->templates = $templates;
	}

	private function file( $folder, $slug ) {
		return WP_CONTENT_DIR . '/' . self::DIR . '/' . $folder . '/' . $slug . '.json';
	}

	private function read( $file ) {
		$data = is_file( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : null;

		return is_array( $data ) ? $data : null;
	}

	private function write( $file, array $data ) {
		wp_mkdir_p( dirname( $file ) );

		$json = wp_json_encode( $data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n";

		if ( false === file_put_contents( $file, $json, LOCK_EX ) ) {
			return new WP_Error( 'desk_studio_write', 'Could not write ' . basename( $file ) . '.', array( 'status' => 500 ) );
		}

		return true;
	}

	/** Every type with its fields, sorted by name. */
	public function all() {
		$list  = array();
		$files = glob( WP_CONTENT_DIR . '/' . self::DIR . '/post-types/*.json' );

		foreach ( $files ? $files : array() as $file ) {
			$type = $this->read( $file );

			if ( $type && ! empty( $type['slug'] ) ) {
				$list[] = $this->shape( $type );
			}
		}

		usort( $list, fn( $a, $b ) => strcmp( $a['plural'], $b['plural'] ) );

		return $list;
	}

	public function get( $slug ) {
		$type = $this->read( $this->file( 'post-types', $slug ) );

		return $type ? $this->shape( $type ) : null;
	}

	private function shape( array $type ) {
		$fields = $this->read( $this->file( 'fields', $type['slug'] ) );

		return array(
			'slug'        => (string) $type['slug'],
			'singular'    => (string) ( $type['singular'] ?? $type['slug'] ),
			'plural'      => (string) ( $type['plural'] ?? $type['slug'] ),
			'icon'        => (string) ( $type['icon'] ?? 'dashicons-admin-post' ),
			'supports'    => array_values( array_diff( (array) ( $type['supports'] ?? array( 'title', 'editor' ) ), array( 'custom-fields' ) ) ),
			'has_archive' => (bool) ( $type['has_archive'] ?? false ),
			'fields'      => $fields && isset( $fields['fields'] ) ? array_values( (array) $fields['fields'] ) : array(),
		);
	}

	/**
	 * Creates (input new = true) or updates a type. Creating also makes its templates.
	 *
	 * @return array|WP_Error The saved type.
	 */
	public function save( array $input ) {
		$slug   = (string) ( $input['slug'] ?? '' );
		$is_new = ! empty( $input['new'] );
		$old    = $this->get( $slug );

		if ( $is_new ) {
			$error = $this->check_slug( $slug );

			if ( $error ) {
				return $error;
			}
		} elseif ( ! $old ) {
			return new WP_Error( 'desk_studio_type', 'This content type does not exist.', array( 'status' => 404 ) );
		}

		$plural   = trim( sanitize_text_field( (string) ( $input['plural'] ?? '' ) ) );
		$singular = trim( sanitize_text_field( (string) ( $input['singular'] ?? '' ) ) );

		if ( '' === $plural || '' === $singular ) {
			return new WP_Error( 'desk_studio_type', 'Give the type a plural and a singular name.', array( 'status' => 400 ) );
		}

		$supports = array_values( array_intersect( self::SUPPORTS, (array) ( $input['supports'] ?? array( 'title', 'editor' ) ) ) );
		$icon     = preg_match( '/^dashicons-[a-z0-9-]+$/', (string) ( $input['icon'] ?? '' ) ) ? (string) $input['icon'] : 'dashicons-admin-post';
		$archive  = ! empty( $input['has_archive'] ); // off unless asked for

		$result = $this->write(
			$this->file( 'post-types', $slug ),
			array(
				'slug'        => $slug,
				'singular'    => $singular,
				'plural'      => $plural,
				'icon'        => $icon,
				'supports'    => $supports,
				'has_archive' => $archive,
			)
		);

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		if ( $is_new ) {
			$this->write(
				$this->file( 'fields', $slug ),
				array(
					'post_type' => $slug,
					'fields'    => array(),
				)
			);
		}

		// Templates: single always; archive when it has one. Existing files are never touched.
		$this->ensure_template( 'single-' . $slug );

		if ( $archive ) {
			$this->ensure_template( 'archive-' . $slug );
		}

		return $this->get( $slug );
	}

	private function ensure_template( $template ) {
		if ( ! is_file( WP_CONTENT_DIR . '/' . $this->templates->path( $template ) ) ) {
			$this->templates->create( $template );
		}
	}

	/** @return WP_Error|null */
	private function check_slug( $slug ) {
		if ( ! preg_match( '/^[a-z][a-z0-9-]{0,19}$/', $slug ) ) {
			return new WP_Error( 'desk_studio_type', 'The address must be lowercase letters, numbers and dashes, start with a letter, at most 20 characters.', array( 'status' => 400 ) );
		}

		if ( in_array( $slug, self::RESERVED, true ) ) {
			return new WP_Error( 'desk_studio_type', '"' . $slug . '" is used by WordPress. Pick another name.', array( 'status' => 400 ) );
		}

		if ( is_file( $this->file( 'post-types', $slug ) ) ) {
			return new WP_Error( 'desk_studio_type', 'A content type with this address already exists.', array( 'status' => 409 ) );
		}

		if ( post_type_exists( $slug ) ) {
			return new WP_Error( 'desk_studio_type', '"' . $slug . '" is already a post type on this site (a plugin made it).', array( 'status' => 409 ) );
		}

		return null;
	}

	/**
	 * Deletes a type's schema files and, when asked, its templates. Its posts stay in the database
	 * (hidden until a type with the same address exists again).
	 *
	 * @return true|WP_Error
	 */
	public function delete( $slug, $with_templates ) {
		if ( ! $this->get( $slug ) ) {
			return new WP_Error( 'desk_studio_type', 'This content type does not exist.', array( 'status' => 404 ) );
		}

		wp_delete_file( $this->file( 'post-types', $slug ) );
		wp_delete_file( $this->file( 'fields', $slug ) );

		if ( $with_templates ) {
			foreach ( array( 'single-' . $slug, 'archive-' . $slug ) as $template ) {
				if ( is_file( WP_CONTENT_DIR . '/' . $this->templates->path( $template ) ) ) {
					$this->templates->delete( $template );
				}
			}
		}

		return true;
	}

	/**
	 * Replaces a type's fields. Keys: lowercase, digits, underscores; unique.
	 *
	 * @return array|WP_Error The saved type.
	 */
	public function save_fields( $slug, $fields ) {
		if ( ! $this->get( $slug ) ) {
			return new WP_Error( 'desk_studio_type', 'This content type does not exist.', array( 'status' => 404 ) );
		}

		$clean = array();
		$keys  = array();

		foreach ( (array) $fields as $field ) {
			$field = (array) $field;
			$key   = (string) ( $field['key'] ?? '' );
			$label = trim( sanitize_text_field( (string) ( $field['label'] ?? '' ) ) );

			if ( '' === $label ) {
				return new WP_Error( 'desk_studio_field', 'Every field needs a name.', array( 'status' => 400 ) );
			}

			if ( ! preg_match( '/^[a-z][a-z0-9_]{0,40}$/', $key ) ) {
				return new WP_Error( 'desk_studio_field', 'Field "' . $label . '": the key must be lowercase letters, numbers and underscores, starting with a letter.', array( 'status' => 400 ) );
			}

			if ( isset( $keys[ $key ] ) ) {
				return new WP_Error( 'desk_studio_field', 'Two fields use the key "' . $key . '". Rename one.', array( 'status' => 400 ) );
			}

			$keys[ $key ] = true;
			$type         = in_array( $field['type'] ?? '', self::FIELD_TYPES, true ) ? $field['type'] : 'text';
			$item         = array(
				'key'      => $key,
				'label'    => $label,
				'type'     => $type,
				'help'     => sanitize_text_field( (string) ( $field['help'] ?? '' ) ),
				'default'  => $this->default_value( $type, $field['default'] ?? '' ),
				'required' => ! empty( $field['required'] ),
			);

			// Width in Gutenberg's fields box (Runtime Desk_Field_Box); empty = picked by type.
			if ( in_array( $field['width'] ?? '', array( 'full', 'half', 'third', 'quarter' ), true ) ) {
				$item['width'] = $field['width'];
			}

			if ( in_array( $type, array( 'text', 'textarea' ), true ) ) {
				$item['maxLength'] = max( 0, (int) ( $field['maxLength'] ?? 0 ) );
			}

			if ( 'number' === $type ) {
				$item['min'] = is_numeric( $field['min'] ?? null ) ? (float) $field['min'] : null;
				$item['max'] = is_numeric( $field['max'] ?? null ) ? (float) $field['max'] : null;
			}

			if ( 'select' === $type ) {
				$choices         = array_map( fn( $c ) => trim( sanitize_text_field( (string) $c ) ), (array) ( $field['choices'] ?? array() ) );
				$item['choices'] = array_values( array_unique( array_filter( $choices, 'strlen' ) ) );
			}

			$clean[] = $item;
		}

		$result = $this->write(
			$this->file( 'fields', $slug ),
			array(
				'post_type' => $slug,
				'fields'    => $clean,
			)
		);

		return is_wp_error( $result ) ? $result : $this->get( $slug );
	}

	private function default_value( $type, $value ) {
		if ( 'number' === $type ) {
			return is_numeric( $value ) ? (float) $value : 0;
		}

		if ( 'toggle' === $type ) {
			return (bool) $value && 'false' !== $value;
		}

		return sanitize_text_field( (string) $value );
	}

	// ---- Items: the posts of a type, filled in from the hub (title, status, field values) ----

	const STATUSES = array( 'draft', 'publish', 'pending', 'private' );

	/** A post of one of the hub's types, or null (other posts are never touched from here). */
	private function own_post( $id ) {
		$post = get_post( (int) $id );

		return $post && 'trash' !== $post->post_status && $this->get( $post->post_type ) ? $post : null;
	}

	/** @return array|WP_Error { id, type, title, status, edit, view, meta: { key: value } } */
	public function item( $id ) {
		$post = $this->own_post( $id );

		if ( ! $post ) {
			return new WP_Error( 'desk_studio_item', 'This item does not exist.', array( 'status' => 404 ) );
		}

		$meta = array();

		foreach ( $this->get( $post->post_type )['fields'] as $field ) {
			$value = metadata_exists( 'post', $post->ID, $field['key'] ) ? get_post_meta( $post->ID, $field['key'], true ) : ( $field['default'] ?? '' );

			// The database keeps everything as text: numbers and toggles come back as their type.
			if ( 'number' === $field['type'] ) {
				$value = is_numeric( $value ) ? (float) $value : 0;
			} elseif ( 'toggle' === $field['type'] ) {
				$value = (bool) $value && 'false' !== $value;
			}

			$meta[ $field['key'] ] = $value;
		}

		return array(
			'id'     => $post->ID,
			'type'   => $post->post_type,
			'title'  => $post->post_title,
			'status' => $post->post_status,
			'edit'   => (string) get_edit_post_link( $post->ID, 'raw' ),
			'view'   => (string) get_permalink( $post ),
			'meta'   => $meta,
		);
	}

	/**
	 * Creates (no id) or updates an item: title, status, and the type's field values. Values are
	 * cleaned by the Runtime plugin's rules for each field type (sanitize_meta).
	 *
	 * @return array|WP_Error The saved item.
	 */
	public function save_item( array $input ) {
		$id   = (int) ( $input['id'] ?? 0 );
		$slug = (string) ( $input['type'] ?? '' );

		if ( $id ) {
			$post = $this->own_post( $id );

			if ( ! $post ) {
				return new WP_Error( 'desk_studio_item', 'This item does not exist.', array( 'status' => 404 ) );
			}

			$slug = $post->post_type;
		} elseif ( ! $this->get( $slug ) || ! post_type_exists( $slug ) ) {
			return new WP_Error( 'desk_studio_item', 'Unknown content type.', array( 'status' => 400 ) );
		}

		$status = in_array( $input['status'] ?? '', self::STATUSES, true ) ? $input['status'] : 'draft';
		$data   = array(
			'post_type'   => $slug,
			'post_title'  => sanitize_text_field( (string) ( $input['title'] ?? '' ) ),
			'post_status' => $status,
		);

		if ( $id ) {
			$data['ID'] = $id;
			$result     = wp_update_post( wp_slash( $data ), true );
		} else {
			$result = wp_insert_post( wp_slash( $data ), true );
		}

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$meta = (array) ( $input['meta'] ?? array() );

		foreach ( $this->get( $slug )['fields'] as $field ) {
			if ( array_key_exists( $field['key'], $meta ) ) {
				update_post_meta( (int) $result, $field['key'], wp_slash( $meta[ $field['key'] ] ) );
			}
		}

		return $this->item( (int) $result );
	}

	/** A draft copy: title + " (copy)", same field values. */
	public function duplicate_item( $id ) {
		$item = $this->item( $id );

		if ( is_wp_error( $item ) ) {
			return $item;
		}

		return $this->save_item(
			array(
				'type'   => $item['type'],
				'title'  => $item['title'] . ' (copy)',
				'status' => 'draft',
				'meta'   => $item['meta'],
			)
		);
	}

	/** Moves an item to the WordPress bin (it can be restored there). */
	public function delete_item( $id ) {
		$post = $this->own_post( $id );

		if ( ! $post ) {
			return new WP_Error( 'desk_studio_item', 'This item does not exist.', array( 'status' => 404 ) );
		}

		return wp_trash_post( $post->ID ) ? array( 'deleted' => $post->ID ) : new WP_Error( 'desk_studio_item', 'Could not delete the item.', array( 'status' => 500 ) );
	}

	/**
	 * The type's posts as written in WordPress (newest change first), with edit links.
	 *
	 * @return array { items: [ { id, title, status, modified, edit, view } ], new: url }
	 */
	public function items( $slug ) {
		$items = array();

		if ( post_type_exists( $slug ) ) {
			$posts = get_posts(
				array(
					'post_type'   => $slug,
					'post_status' => array( 'publish', 'draft', 'pending', 'private', 'future' ),
					'numberposts' => 100,
					'orderby'     => 'modified',
					'order'       => 'DESC',
				)
			);

			foreach ( $posts as $post ) {
				$items[] = array(
					'id'       => $post->ID,
					'title'    => get_the_title( $post ) ? get_the_title( $post ) : '(no title)',
					'status'   => $post->post_status,
					'modified' => mysql2date( 'M j, Y', $post->post_modified ),
					'edit'     => (string) get_edit_post_link( $post->ID, 'raw' ),
					'view'     => (string) get_permalink( $post ),
				);
			}
		}

		return array(
			'items' => $items,
			'new'   => admin_url( 'post-new.php?post_type=' . $slug ),
		);
	}
}
