<?php
/**
 * REST routes for components and for compiling SCSS.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Build_Api {

	private $parts;
	private $compiler;
	private $design;
	private $templates;
	private $selection;
	private $site_settings;
	private $helper;
	private $fonts;

	public function __construct( Desk_Studio_Parts $parts, Desk_Studio_Compiler $compiler, Desk_Studio_Design $design, Desk_Studio_Templates $templates, Desk_Studio_Selection $selection, Desk_Studio_Site_Settings $site_settings, Desk_Studio_Helper $helper, Desk_Studio_Fonts $fonts ) {
		$this->parts         = $parts;
		$this->compiler      = $compiler;
		$this->design        = $design;
		$this->templates     = $templates;
		$this->selection     = $selection;
		$this->site_settings = $site_settings;
		$this->helper        = $helper;
		$this->fonts         = $fonts;
	}

	public function register() {
		add_action( 'rest_api_init', array( $this, 'routes' ) );
	}

	public function routes() {
		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/parts',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this, 'list_parts' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => array( $this, 'create_part' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
					'args'                => array(
						'name' => array(
							'required' => true,
							'type'     => 'string',
						),
					),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/parts/delete',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'delete_part' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				'args'                => array(
					'name' => array(
						'required' => true,
						'type'     => 'string',
					),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/parts/rename',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'rename_part' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				'args'                => array(
					'from' => array(
						'required' => true,
						'type'     => 'string',
					),
					'to'   => array(
						'required' => true,
						'type'     => 'string',
					),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/templates',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this, 'list_templates' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => array( $this, 'create_template' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
					'args'                => array(
						'slug' => array(
							'required' => true,
							'type'     => 'string',
						),
					),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/templates/board',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'template_board' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/templates/(?P<action>delete|rename|page)',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'template_action' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		// Menu editor: links of the Navigation blocks in a part (header, footer).
		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/menus',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => fn( WP_REST_Request $request ) => ( new Desk_Studio_Menus() )->read( (string) $request['part'] ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => fn( WP_REST_Request $request ) => ( new Desk_Studio_Menus() )->save( (string) $request['part'], (int) $request['index'], (array) $request['links'] ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
			)
		);

		// Content hub: post types and their fields (Runtime schema files).
		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/content-types',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => fn() => $this->content_types()->all(),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => fn( WP_REST_Request $request ) => $this->content_types()->save( (array) $request->get_json_params() ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/content-types/(?P<action>delete|fields|items|item|item-save|item-duplicate|item-delete)',
			array(
				'methods'             => array( 'GET', 'POST' ),
				'callback'            => array( $this, 'content_type_action' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/design',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this, 'get_design' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => array( $this, 'save_design' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
			)
		);

		// Design view: the generated tokens for unsaved values (Output), swap a typed size for a
		// step, the font catalogue, one font file.
		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/design/preview',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'preview_design' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/design/replace-size',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'replace_size' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/design/fonts',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'font_catalogue' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/design/fonts/get',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'font_file' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/state',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'state' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/site-settings',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this->site_settings, 'read' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => array( $this, 'save_site_settings' ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/selection',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'save_selection' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/helper',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'helper' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/helper/(?P<action>start|stop|autostart)',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'helper_action' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/compile',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'compile' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
			)
		);
	}

	/**
	 * The terminal helper: running (it answers), port and token, autostart. Start, stop, autostart.
	 */
	public function helper() {
		return $this->helper->status();
	}

	public function helper_action( WP_REST_Request $request ) {
		switch ( $request['action'] ) {
			case 'start':
				return $this->helper->start();
			case 'stop':
				return $this->helper->stop();
			case 'autostart':
				return $this->helper->set_autostart( ! empty( $request['on'] ) );
		}

		return new WP_Error( 'desk_helper', 'Unknown action.', array( 'status' => 400 ) );
	}

	/**
	 * A short fingerprint of every editable file (path and modified time).
	 * Studio asks for it every second or two and refreshes when it changes.
	 */
	public function state() {
		$parts = array();

		foreach ( Desk_Studio_Files::ROOTS as $root ) {
			$base = WP_CONTENT_DIR . '/' . $root;

			if ( ! is_dir( $base ) ) {
				continue;
			}

			$items = new RecursiveIteratorIterator(
				new RecursiveDirectoryIterator( $base, FilesystemIterator::SKIP_DOTS )
			);

			foreach ( $items as $item ) {
				if ( $item->isFile() && 'main.css' !== $item->getFilename() && in_array( strtolower( $item->getExtension() ), Desk_Studio_Files::EXTENSIONS, true ) ) {
					$parts[] = $item->getPathname() . ':' . $item->getMTime();
				}
			}
		}

		sort( $parts );

		return array( 'sig' => md5( implode( '|', $parts ) ) );
	}

	public function save_site_settings( WP_REST_Request $request ) {
		return $this->site_settings->save( $request->get_json_params() );
	}

	public function save_selection( WP_REST_Request $request ) {
		$result = $this->selection->write( (array) $request->get_json_params() );

		return is_wp_error( $result ) ? $result : array( 'saved' => true );
	}

	public function list_templates() {
		return $this->templates->all();
	}

	private $content_types = null;

	private function content_types() {
		if ( null === $this->content_types ) {
			$this->content_types = new Desk_Studio_Content_Types( $this->templates );
		}

		return $this->content_types;
	}

	/** delete { slug, templates }, fields { slug, fields }, items ?slug. */
	public function content_type_action( WP_REST_Request $request ) {
		$slug = (string) $request['slug'];

		switch ( $request['action'] ) {
			case 'delete':
				$result = $this->content_types()->delete( $slug, ! empty( $request['templates'] ) );
				return is_wp_error( $result ) ? $result : array( 'deleted' => $slug );

			case 'fields':
				return $this->content_types()->save_fields( $slug, (array) $request['fields'] );

			case 'item':
				return $this->content_types()->item( (int) $request['id'] );

			case 'item-save':
				return $this->content_types()->save_item( (array) $request->get_json_params() );

			case 'item-duplicate':
				return $this->content_types()->duplicate_item( (int) $request['id'] );

			case 'item-delete':
				return $this->content_types()->delete_item( (int) $request['id'] );

			default:
				return $this->content_types()->items( $slug );
		}
	}

	/** The Templates canvas: templates grouped by post type. */
	public function template_board() {
		return ( new Desk_Studio_Template_Board( $this->templates ) )->groups();
	}

	/**
	 * delete { slug }, rename { from, to }, page { key } (About, Contact, ...).
	 * Returns the template the action leaves behind (rename, page), or { deleted }.
	 */
	public function template_action( WP_REST_Request $request ) {
		switch ( $request['action'] ) {
			case 'delete':
				$slug   = (string) $request['slug'];
				$result = $this->templates->delete( $slug );
				return is_wp_error( $result ) ? $result : array( 'deleted' => $slug );

			case 'rename':
				$to     = (string) $request['to'];
				$result = $this->templates->rename( (string) $request['from'], $to );
				return is_wp_error( $result ) ? $result : $this->templates->entry( $to );

			default:
				$key    = (string) $request['key'];
				$result = $this->templates->create_page( $key );
				return is_wp_error( $result ) ? $result : $this->templates->entry( 'page-' . $key );
		}
	}

	public function create_template( WP_REST_Request $request ) {
		$slug   = (string) $request['slug'];
		$result = $this->templates->create( $slug );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return array(
			'slug'    => $slug,
			'title'   => $this->templates->title( $slug ),
			'file'    => $this->templates->path( $slug ),
			'preview' => $this->templates->preview( $slug ),
		);
	}

	public function get_design( WP_REST_Request $request ) {
		return $this->design->read( (bool) $request['tidy'] );
	}

	public function save_design( WP_REST_Request $request ) {
		return $this->design->save( $request['colors'], $request['fonts'], $request['styles'], $request['scale'] );
	}

	public function preview_design( WP_REST_Request $request ) {
		return $this->design->preview( $request['colors'], $request['fonts'], $request['styles'], $request['scale'] );
	}

	public function replace_size( WP_REST_Request $request ) {
		return $this->design->replace_size( $request['value'], $request['slug'], $request['skip'] );
	}

	public function font_catalogue() {
		return $this->fonts->catalogue();
	}

	public function font_file( WP_REST_Request $request ) {
		return $this->fonts->fetch( $request['id'], $request['weight'], $request['style'] );
	}

	public function list_parts() {
		return $this->parts->all();
	}

	public function create_part( WP_REST_Request $request ) {
		$name   = (string) $request['name'];
		$result = $this->parts->create( $name );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$compiled = $this->compiler->compile();

		return array(
			'name'    => $name,
			'files'   => $this->parts->paths( $name ),
			'compile' => $this->compile_report( $compiled ),
		);
	}

	/**
	 * Deletes an unused part's files, then rebuilds main.css without its styles.
	 */
	public function delete_part( WP_REST_Request $request ) {
		$result = $this->parts->delete( (string) $request['name'] );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return array(
			'deleted' => true,
			'compile' => $this->compile_report( $this->compiler->compile() ),
		);
	}

	public function rename_part( WP_REST_Request $request ) {
		$to     = (string) $request['to'];
		$result = $this->parts->rename( (string) $request['from'], $to );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return array(
			'name'    => $to,
			'files'   => $this->parts->paths( $to ),
			'compile' => $this->compile_report( $this->compiler->compile() ),
		);
	}

	/**
	 * Compiles only when a SCSS file is newer than main.css. Claude may have edited SCSS on disk.
	 */
	public function compile() {
		if ( ! $this->compiler->is_stale() ) {
			return array(
				'compiled' => false,
				'error'    => null,
			);
		}

		$report             = $this->compile_report( $this->compiler->compile() );
		$report['compiled'] = true;

		return $report;
	}

	private function compile_report( $result ) {
		return array(
			'error' => is_wp_error( $result ) ? $result->get_error_message() : null,
		);
	}
}
