<?php
/**
 * Components: reusable pieces built once in Desk Studio, used many times, each copy with its
 * own values. Files in the theme (so they deploy):
 *
 *   components/{name}.html              its block markup (one outer element)
 *   components/{name}.json              { "title": "Car Card", "props": [ { key, label, type, default } ] }
 *   styles/components/_{name}.scss      its styles (compiled into main.css like a part's)
 *   assets/js/components/{name}.js      its script, loaded only where it is drawn (optional)
 *
 * A copy on a page is one block: <!-- wp:desk/component {"name":"cta","props":{"heading":"Hi"}} /-->
 * Inside the component, an element shows a property through Block Bindings, source "desk/prop":
 *   "metadata":{"bindings":{"content":{"source":"desk/prop","args":{"key":"heading"}}}}
 *
 * In a loop (a query's post template) a copy can take properties from the current post instead:
 *   "map":{"title":"post.title","price":"meta.price"}   (see value_from_post for the sources)
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Components {

	const DIR = 'components';

	/** Property types. Anything else is read as text. */
	const TYPES = array( 'text', 'textarea', 'url', 'image', 'number' );

	/** Where a loop can take a property from, besides the post's own fields ("meta.{key}"). */
	const POST_SOURCES = array( 'post.title', 'post.link_title', 'post.url', 'post.image', 'post.image_alt', 'post.excerpt', 'post.date' );

	/** Components being drawn right now, so a component that holds itself cannot loop forever. */
	private $drawing = array();

	/** name => definition, read once per request. */
	private $definitions = null;

	public function register() {
		add_action( 'init', array( $this, 'register_block' ) );
		add_action( 'init', array( $this, 'register_source' ) );
		add_filter( 'render_block_core/image', array( $this, 'drop_empty_image' ), 20, 2 );
	}

	/**
	 * An image whose address comes from a property that is empty (a post without a featured
	 * image) is left out, instead of showing a broken image.
	 */
	public function drop_empty_image( $html, $block ) {
		$source = $block['attrs']['metadata']['bindings']['url']['source'] ?? '';

		if ( 'desk/prop' !== $source ) {
			return $html;
		}

		$tags = new WP_HTML_Tag_Processor( $html );

		return $tags->next_tag( 'img' ) && '' === trim( (string) $tags->get_attribute( 'src' ) ) ? '' : $html;
	}

	public function register_block() {
		wp_register_script(
			'desk-component-editor',
			plugins_url( 'assets/component-editor.js', DESK_RUNTIME_DIR . 'desk-runtime.php' ),
			array( 'wp-blocks', 'wp-element', 'wp-components', 'wp-block-editor', 'wp-server-side-render' ),
			DESK_RUNTIME_VERSION,
			true
		);

		// The editor (Gutenberg) needs the list of components and their properties.
		wp_add_inline_script( 'desk-component-editor', 'window.deskComponents = ' . wp_json_encode( (object) $this->definitions() ) . ';', 'before' );

		register_block_type(
			'desk/component',
			array(
				'api_version'           => 3,
				'title'                 => 'Component',
				'category'              => 'design',
				'icon'                  => 'screenoptions',
				'description'           => 'A component built in Desk Studio.',
				'attributes'            => array(
					'name'  => array(
						'type'    => 'string',
						'default' => '',
					),
					'props' => array(
						'type'    => 'object',
						'default' => array(),
					),
					'map'   => array(
						'type'    => 'object',
						'default' => array(),
					),
				),
				'uses_context'          => array( 'postId', 'postType' ),
				'supports'              => array(
					'html'            => false,
					'className'       => false,
					'customClassName' => false,
				),
				'editor_script_handles' => array( 'desk-component-editor' ),
				'render_callback'       => array( $this, 'render' ),
			)
		);
	}

	public function register_source() {
		register_block_bindings_source(
			'desk/prop',
			array(
				'label'              => 'Component property',
				'get_value_callback' => array( $this, 'prop_value' ),
				'uses_context'       => array( 'desk/props' ),
			)
		);
	}

	/**
	 * The value of a property for a bound element, or null to keep the element's own text.
	 */
	public function prop_value( array $args, $block, $attribute ) {
		$props = isset( $block->context['desk/props'] ) && is_array( $block->context['desk/props'] ) ? $block->context['desk/props'] : array();
		$key   = isset( $args['key'] ) ? (string) $args['key'] : '';

		if ( '' === $key || ! isset( $props[ $key ] ) || '' === (string) $props[ $key ] ) {
			return null;
		}

		$value = (string) $props[ $key ];

		return in_array( $attribute, array( 'url' ), true ) ? esc_url_raw( $value ) : $value;
	}

	/**
	 * Draws a copy: the component's blocks, with its values handed down as context.
	 */
	public function render( $attributes, $content, $block ) {
		$name       = sanitize_key( (string) ( $attributes['name'] ?? '' ) );
		$definition = $this->definition( $name );
		$markup     = null === $definition ? null : $this->markup( $name );

		if ( null === $markup || isset( $this->drawing[ $name ] ) ) {
			return '';
		}

		$post_id = isset( $block->context['postId'] ) ? (int) $block->context['postId'] : (int) get_the_ID();
		$props   = $this->values( $definition, (array) ( $attributes['props'] ?? array() ), (array) ( $attributes['map'] ?? array() ), $post_id );
		$context = array_merge(
			array(
				'postId'   => $post_id,
				'postType' => get_post_type( $post_id ),
			),
			is_array( $block->context ) ? $block->context : array(),
			array( 'desk/props' => $props )
		);

		$this->drawing[ $name ] = true;
		$html                   = '';

		foreach ( parse_blocks( $markup ) as $parsed ) {
			if ( empty( $parsed['blockName'] ) ) {
				$html .= trim( (string) $parsed['innerHTML'] ) ? $parsed['innerHTML'] : '';
				continue;
			}

			$html .= ( new WP_Block( $parsed, $context ) )->render();
		}

		unset( $this->drawing[ $name ] );
		$this->enqueue_script( $name );

		return $html;
	}

	/**
	 * Each property's value: the copy's own value, else (in a loop) the mapped post value,
	 * else the property's default.
	 */
	private function values( array $definition, array $props, array $map, $post_id ) {
		$values = array();

		foreach ( $definition['props'] as $prop ) {
			$key   = $prop['key'];
			$value = isset( $props[ $key ] ) ? (string) $props[ $key ] : '';

			// From the post: what the post has, even nothing (a car without a fuel type shows no
			// fuel, not the default). Defaults are for typed values and the component's preview.
			if ( '' === $value && isset( $map[ $key ] ) ) {
				$values[ $key ] = $post_id ? (string) $this->value_from_post( (string) $map[ $key ], $post_id ) : '';
				continue;
			}

			$values[ $key ] = '' !== $value ? $value : (string) $prop['default'];
		}

		return $values;
	}

	/**
	 * post.title, post.link_title (the title as a link), post.url, post.image (featured image URL),
	 * post.image_alt, post.excerpt, post.date, or meta.{key} (one of the post's fields).
	 */
	public function value_from_post( $source, $post_id ) {
		if ( 0 === strpos( $source, 'meta.' ) ) {
			$value = get_post_meta( $post_id, substr( $source, 5 ), true );
			return is_scalar( $value ) ? (string) $value : '';
		}

		switch ( $source ) {
			case 'post.title':
				return get_the_title( $post_id );
			case 'post.link_title':
				return '<a href="' . esc_url( get_permalink( $post_id ) ) . '">' . get_the_title( $post_id ) . '</a>';
			case 'post.url':
				return (string) get_permalink( $post_id );
			case 'post.image':
				return (string) get_the_post_thumbnail_url( $post_id, 'large' );
			case 'post.image_alt':
				return (string) get_post_meta( (int) get_post_thumbnail_id( $post_id ), '_wp_attachment_image_alt', true );
			case 'post.excerpt':
				return get_the_excerpt( $post_id );
			case 'post.date':
				return get_the_date( '', $post_id );
		}

		return '';
	}

	/**
	 * The component's markup. Studio's live preview can hand in unsaved text (filter).
	 */
	private function markup( $name ) {
		$file   = $this->dir() . '/' . $name . '.html';
		$markup = is_file( $file ) ? (string) file_get_contents( $file ) : null;

		return apply_filters( 'desk_component_markup', $markup, $name );
	}

	private function enqueue_script( $name ) {
		$file = get_stylesheet_directory() . '/assets/js/components/' . $name . '.js';

		if ( self::has_code( $file ) ) {
			wp_enqueue_script(
				'desk-' . $name,
				get_stylesheet_directory_uri() . '/assets/js/components/' . $name . '.js',
				array(),
				filemtime( $file ),
				array(
					'in_footer' => true,
					'strategy'  => 'defer',
				)
			);
		}
	}

	/**
	 * True when a script file holds code, not only comments and blank lines (new components start
	 * with an empty or placeholder script; loading it would cost a request for nothing).
	 */
	public static function has_code( $file ) {
		static $seen = array();

		if ( ! isset( $seen[ $file ] ) ) {
			$code          = is_file( $file ) ? (string) file_get_contents( $file ) : '';
			$code          = preg_replace( '#/\*.*?\*/#s', '', $code );
			$code          = preg_replace( '#^\s*//.*$#m', '', $code );
			$seen[ $file ] = '' !== trim( $code );
		}

		return $seen[ $file ];
	}

	// ---- Definitions ----

	public function definition( $name ) {
		$all = $this->definitions();

		return isset( $all[ $name ] ) ? $all[ $name ] : null;
	}

	/**
	 * Every component: name => { title, props: [ { key, label, type, default } ] }.
	 */
	public function definitions() {
		if ( null !== $this->definitions ) {
			return $this->definitions;
		}

		$this->definitions = array();

		foreach ( glob( $this->dir() . '/*.json' ) ?: array() as $file ) {
			$name = basename( $file, '.json' );
			$data = json_decode( (string) file_get_contents( $file ), true );

			if ( ! preg_match( '/^[a-z][a-z0-9-]*$/', $name ) || ! is_array( $data ) ) {
				continue;
			}

			$this->definitions[ $name ] = array(
				'title' => isset( $data['title'] ) ? (string) $data['title'] : $name,
				'props' => self::clean_props( isset( $data['props'] ) ? $data['props'] : array() ),
			);
		}

		return $this->definitions;
	}

	public static function clean_props( $props ) {
		$clean = array();

		foreach ( is_array( $props ) ? $props : array() as $prop ) {
			$key = isset( $prop['key'] ) ? (string) $prop['key'] : '';

			if ( ! preg_match( '/^[a-z][a-z0-9_]*$/', $key ) || isset( $clean[ $key ] ) ) {
				continue;
			}

			$type = isset( $prop['type'] ) && in_array( $prop['type'], self::TYPES, true ) ? $prop['type'] : 'text';

			$clean[ $key ] = array(
				'key'     => $key,
				'label'   => isset( $prop['label'] ) && '' !== trim( (string) $prop['label'] ) ? (string) $prop['label'] : $key,
				'type'    => $type,
				'default' => isset( $prop['default'] ) ? (string) $prop['default'] : '',
			);
		}

		return array_values( $clean );
	}

	private function dir() {
		return get_stylesheet_directory() . '/' . self::DIR;
	}
}
