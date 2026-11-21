<?php
/**
 * Content push, laptop side: sends this site's items (Content hub types and pages) and Media
 * Library entries to the server's WordPress, where Runtime's Desk_Content_Receiver saves them.
 *
 * - Studio signs in with the Application Password from Settings > Deploy, over HTTPS.
 * - Each item and image gets a hidden id (_desk_uid) here the first time; the server matches on
 *   it, so sending again updates instead of duplicating. Whatever the server made itself (blog
 *   posts, comments, form entries) has no such id and is never touched.
 * - Not sent: blog posts (written on the server), anything in the bin, post types without a
 *   schema file. Items deleted here stay on the server (listed, never removed).
 * - The image files themselves travel with a files deploy (uploads are in Git); this sends only
 *   their Media Library entries. The server reports files it does not have yet.
 * - "Changed" = the item's content hash differs from the one the server stored at the last push.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Content_Push {

	const UID      = '_desk_uid';
	const STATUSES = array( 'publish', 'draft', 'pending', 'private', 'future' );

	/** Runtime's notes about each image's WebP, copied with it. */
	const MEDIA_META = array( '_desk_webp_quality', '_desk_webp_kept', '_desk_webp_done' );

	private $deploy;
	private $seen = array();

	public function __construct( Desk_Studio_Deploy $deploy ) {
		$this->deploy = $deploy;
	}

	// ---- Talking to the server ----

	/** Settings > Deploy "Check sign-in": who Studio is on the server, and its Runtime version. */
	public function hello( $target ) {
		return $this->remote( $target, 'GET', '/content/hello' );
	}

	private function remote( $target, $method, $route, $body = null ) {
		$settings = $this->deploy->settings();
		$live     = 'live' === $target;
		$url      = $live ? $settings['liveUrl'] : $settings['stagingUrl'];
		$user     = $live ? $settings['liveUser'] : $settings['stagingUser'];
		$pass     = $live ? $settings['livePass'] : $settings['stagingPass'];
		$name     = $live ? 'live' : 'staging';

		if ( $live && ! $settings['liveOn'] ) {
			return $this->error( 'Live is not set up. Settings > Deploy > Live site.' );
		}

		if ( ! $url ) {
			return $this->error( 'Set the ' . $name . ' address in Settings > Deploy first.' );
		}

		if ( ! $user || ! $pass ) {
			return $this->error( 'Studio cannot sign in to ' . $name . ' yet: add its WordPress user and Application Password in Settings > Deploy.' );
		}

		$args = array(
			'method'  => $method,
			'timeout' => 90,
			'headers' => array(
				'Authorization' => 'Basic ' . base64_encode( $user . ':' . $pass ), // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
				'Accept'        => 'application/json',
			),
		);

		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json';
			$args['body']                    = wp_json_encode( $body );
		}

		// ?rest_route= works whatever the server's permalink setting is.
		$response = wp_remote_request( $url . '/?rest_route=' . rawurlencode( '/desk/v1' . $route ), $args );

		if ( is_wp_error( $response ) ) {
			return $this->error( ucfirst( $name ) . ' did not answer: ' . $response->get_error_message(), 502 );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$data = json_decode( (string) wp_remote_retrieve_body( $response ), true );

		if ( 200 === $code && is_array( $data ) ) {
			return $data;
		}

		$wp_code = is_array( $data ) ? (string) ( $data['code'] ?? '' ) : '';

		if ( 'rest_no_route' === $wp_code ) {
			return $this->error( 'The Runtime plugin on ' . $name . ' is older than 0.10 or switched off. Deploy files first, then check it is active there.', 409 );
		}

		if ( in_array( $code, array( 401, 403 ), true ) ) {
			return $this->error( ucfirst( $name ) . ' refused the sign-in (' . ( is_array( $data ) && ! empty( $data['message'] ) ? wp_strip_all_tags( $data['message'] ) : $code ) . '). Check the user and the Application Password; the user must be an administrator.', 401 );
		}

		$message = is_array( $data ) && ! empty( $data['message'] ) ? wp_strip_all_tags( $data['message'] ) : 'answered ' . $code;

		return $this->error( ucfirst( $name ) . ': ' . $message, 502 );
	}

	// ---- What there is to send ----

	/** Content hub types: slug -> { label, fields: [keys] }, plus pages. */
	private function types() {
		$dir   = WP_CONTENT_DIR . '/plugins/desk-runtime/schema/';
		$types = array(
			'page' => array(
				'label'  => 'Pages',
				'fields' => array(),
			),
		);

		foreach ( glob( $dir . 'post-types/*.json' ) ? glob( $dir . 'post-types/*.json' ) : array() as $file ) {
			$data = json_decode( (string) file_get_contents( $file ), true );

			if ( is_array( $data ) && ! empty( $data['slug'] ) ) {
				$types[ $data['slug'] ] = array(
					'label'  => (string) ( $data['plural'] ?? $data['slug'] ),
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

	/** Every image in the Media Library, as the server needs it. */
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

			$item['hash'] = md5( wp_json_encode( $item ) );
			$list[ $id ]  = $item;
		}

		return $list;
	}

	/** Every item to send: pages first (parents before children), then each type. */
	private function items( array $media ) {
		$types = $this->types();
		$posts = get_posts(
			array(
				'post_type'      => array_keys( $types ),
				'post_status'    => self::STATUSES,
				'posts_per_page' => -1,
				'orderby'        => 'ID',
				'order'          => 'ASC',
			)
		);

		$depth = static fn( $post ) => 'page' === $post->post_type ? count( get_post_ancestors( $post ) ) : 0;
		$order = array_flip( array_keys( $types ) );

		usort(
			$posts,
			static fn( $a, $b ) => array( $order[ $a->post_type ], $depth( $a ), $a->ID ) <=> array( $order[ $b->post_type ], $depth( $b ), $b->ID )
		);

		// Uids for every post first, so a child can name its parent's.
		foreach ( $posts as $post ) {
			$this->uid( $post->ID );
		}

		$list = array();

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
				'content'   => $post->post_content,
				'excerpt'   => $post->post_excerpt,
				'status'    => $post->post_status,
				'date'      => $post->post_date,
				'order'     => (int) $post->menu_order,
				'parent'    => $post->post_parent ? (string) get_post_meta( $post->post_parent, self::UID, true ) : '',
				'meta'      => $meta,
				'thumbnail' => $thumb && isset( $media[ $thumb ] ) ? $media[ $thumb ]['uid'] : '',
				'media'     => $this->media_in( $post->post_content, $media ),
			);

			$item['hash']      = md5( wp_json_encode( $item ) );
			$item['typeLabel'] = $types[ $post->post_type ]['label'];
			$list[]            = $item;
		}

		return $list;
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

		foreach ( array_unique( array_map( 'intval', $ids ) ) as $id ) {
			if ( isset( $media[ $id ] ) ) {
				$map[ (string) $id ] = $media[ $id ]['uid'];
			}
		}

		return (object) $map;
	}

	// ---- Review and send ----

	/**
	 * What would be sent to $target: every item and image marked new / changed / same, files the
	 * server does not have yet, and items from here that are gone here but still on the server.
	 */
	public function review( $target ) {
		set_time_limit( 120 );

		$media = $this->media();
		$items = $this->items( $media );
		$state = $this->remote( $target, 'POST', '/content/state', array( 'files' => array_values( wp_list_pluck( $media, 'file' ) ) ) );

		if ( is_wp_error( $state ) ) {
			return $state;
		}

		$remote_items = (array) ( $state['items'] ?? array() );
		$remote_media = (array) ( $state['media'] ?? array() );
		$missing      = array_flip( (array) ( $state['missing'] ?? array() ) );
		$out_items    = array();
		$out_media    = array();
		$here         = array();

		foreach ( $items as $item ) {
			$here[ $item['uid'] ] = true;
			$old                  = $remote_items[ $item['uid'] ]['hash'] ?? null;
			$out_items[]          = array(
				'uid'       => $item['uid'],
				'type'      => $item['type'],
				'typeLabel' => $item['typeLabel'],
				'title'     => '' !== $item['title'] ? $item['title'] : '(no title)',
				'status'    => $item['status'],
				'state'     => null === $old ? 'new' : ( $old === $item['hash'] ? 'same' : 'changed' ),
			);
		}

		foreach ( $media as $item ) {
			$old         = $remote_media[ $item['uid'] ] ?? null;
			$out_media[] = array(
				'uid'   => $item['uid'],
				'file'  => $item['file'],
				'state' => isset( $missing[ $item['file'] ] ) ? 'missing' : ( null === $old ? 'new' : ( $old === $item['hash'] ? 'same' : 'changed' ) ),
			);
		}

		$gone = array();

		foreach ( $remote_items as $uid => $info ) {
			if ( ! isset( $here[ $uid ] ) ) {
				$gone[] = array(
					'title'  => (string) ( $info['title'] ?? $uid ),
					'type'   => (string) ( $info['type'] ?? '' ),
					'status' => (string) ( $info['status'] ?? '' ),
				);
			}
		}

		return array(
			'target' => $target,
			'items'  => $out_items,
			'media'  => $out_media,
			'gone'   => $gone,
		);
	}

	/**
	 * Sends one batch: kind "media" or "items", the uids to send. Live needs confirm = "live".
	 */
	public function send( $target, $kind, array $uids, $confirm ) {
		set_time_limit( 180 );

		if ( 'live' === $target && 'live' !== $confirm ) {
			return $this->error( 'Type live to confirm.' );
		}

		$want  = array_flip( array_map( 'strval', $uids ) );
		$media = $this->media();
		$list  = 'media' === $kind ? array_values( $media ) : $this->items( $media );
		$batch = array_values( array_filter( $list, static fn( $item ) => isset( $want[ $item['uid'] ] ) ) );

		if ( ! $batch ) {
			return array(
				'done'   => array(),
				'errors' => array(),
			);
		}

		foreach ( $batch as &$item ) {
			unset( $item['typeLabel'] );
		}
		unset( $item );

		return $this->remote(
			$target,
			'POST',
			'media' === $kind ? '/content/media' : '/content/items',
			array(
				'from'  => array(
					'home'    => home_url(),
					'uploads' => wp_upload_dir()['baseurl'],
				),
				'items' => $batch,
			)
		);
	}

	private function error( $message, $status = 400 ) {
		return new WP_Error( 'desk_content', $message, array( 'status' => $status ) );
	}
}
