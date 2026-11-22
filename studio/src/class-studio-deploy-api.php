<?php
/**
 * REST routes for the Deploy panel (cloud icon) and Settings > Deploy.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Deploy_Api {

	private $deploy;

	public function __construct( Desk_Studio_Deploy $deploy ) {
		$this->deploy = $deploy;
	}

	public function routes() {
		$routes = array(
			// path => array( method, callback )
			'/deploy'          => array( 'GET', fn() => $this->deploy->public_settings() ),
			'/deploy/settings' => array( 'POST', fn( $request ) => $this->deploy->save_settings( $request->get_json_params() ) ),
			'/deploy/github'   => array( 'POST', fn() => $this->deploy->check_github() ),
			'/deploy/repo'     => array( 'POST', fn( $request ) => $this->deploy->set_repo( (string) $request->get_param( 'repo' ) ) ),
			'/deploy/site'     => array( 'POST', fn( $request ) => $this->deploy->check_site( (string) $request->get_param( 'url' ) ) ),
			'/deploy/review'   => array( 'POST', fn() => $this->deploy->review() ),
			'/deploy/pipeline' => array( 'GET', fn() => $this->deploy->pipeline() ),
			'/deploy/check'    => array( 'POST', fn( $request ) => $this->deploy->check( 'live' === $request->get_param( 'target' ) ? 'live' : 'staging' ) ),
			'/deploy/send'     => array( 'POST', fn( $request ) => $this->deploy->send( (string) $request->get_param( 'message' ), (bool) $request->get_param( 'removeDeleted' ) ) ),
			'/deploy/promote'  => array( 'POST', fn( $request ) => $this->deploy->promote( (string) $request->get_param( 'confirm' ) ) ),
			'/deploy/back'     => array( 'POST', fn( $request ) => $this->deploy->go_back( (string) $request->get_param( 'sha' ) ) ),
		);

		foreach ( $routes as $path => $route ) {
			// Each route: array( method, callback ).
			register_rest_route(
				Desk_Studio_Files::REST_NAMESPACE,
				$path,
				array(
					'methods'             => $route[0],
					'callback'            => fn( $request ) => rest_ensure_response( ( $route[1] )( $request ) ),
					'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				)
			);
		}
	}

}
