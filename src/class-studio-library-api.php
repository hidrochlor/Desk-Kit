<?php
/**
 * REST routes for the component library:
 *   GET  library                                   every component (title, props, files, used)
 *   POST library          { title }                makes one
 *   POST library/save     { name, title, props }   its title and properties
 *   POST library/delete   { name }                 deletes an unused one (main.css is rebuilt)
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Library_Api {

	private $library;
	private $compiler;

	public function __construct( Desk_Studio_Library $library, Desk_Studio_Compiler $compiler ) {
		$this->library  = $library;
		$this->compiler = $compiler;
	}

	public function routes() {
		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/library',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => fn() => $this->library->all(),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => fn( WP_REST_Request $request ) => $this->library->create( (string) $request['title'] ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
					'args'                => array(
						'title' => array(
							'required' => true,
							'type'     => 'string',
						),
					),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/library/save',
			array(
				'methods'             => 'POST',
				'callback'            => fn( WP_REST_Request $request ) => $this->library->save( (string) $request['name'], (string) $request['title'], $request['props'] ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				'args'                => array(
					'name'  => array(
						'required' => true,
						'type'     => 'string',
					),
					'title' => array(
						'type'    => 'string',
						'default' => '',
					),
					'props' => array(
						'type'    => 'array',
						'default' => array(),
					),
				),
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/library/delete',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'delete' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				'args'                => array(
					'name' => array(
						'required' => true,
						'type'     => 'string',
					),
				),
			)
		);
	}

	public function delete( WP_REST_Request $request ) {
		$deleted = $this->library->delete( sanitize_key( (string) $request['name'] ) );

		if ( is_wp_error( $deleted ) ) {
			return $deleted;
		}

		$compiled = $this->compiler->compile();

		return array(
			'deleted' => true,
			'compile' => array( 'error' => is_wp_error( $compiled ) ? $compiled->get_error_message() : null ),
		);
	}
}
