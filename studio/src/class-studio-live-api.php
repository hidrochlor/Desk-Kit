<?php
/**
 * REST routes for the live preview (the canvas shows unsaved work):
 *   POST preview/drafts { files: { path: text } }  stores unsaved parts, templates and scripts
 *   POST preview/css    { files: { path: text } }  the site CSS as if the unsaved SCSS were saved
 * Neither writes a theme file.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Live_Api {

	private $drafts;
	private $compiler;

	public function __construct( Desk_Studio_Drafts $drafts, Desk_Studio_Compiler $compiler ) {
		$this->drafts   = $drafts;
		$this->compiler = $compiler;
	}

	public function routes() {
		$files = array(
			'files' => array(
				'type'    => 'object',
				'default' => array(),
			),
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/preview/drafts',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'save_drafts' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				'args'                => $files,
			)
		);

		register_rest_route(
			Desk_Studio_Files::REST_NAMESPACE,
			'/preview/css',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'css' ),
				'permission_callback' => array( 'Desk_Studio_Guard', 'can_use' ),
				'args'                => $files,
			)
		);
	}

	public function save_drafts( WP_REST_Request $request ) {
		return array( 'kept' => $this->drafts->save( $this->files( $request ) ) );
	}

	public function css( WP_REST_Request $request ) {
		$css = $this->compiler->preview( $this->files( $request ) );

		if ( is_wp_error( $css ) ) {
			// A mistake while typing is normal: report it, the canvas keeps the last good CSS.
			return array(
				'css'   => null,
				'error' => $css->get_error_message(),
			);
		}

		return array(
			'css'   => $css,
			'error' => null,
		);
	}

	private function files( WP_REST_Request $request ) {
		$files = $request['files'];

		return is_array( $files ) ? $files : array();
	}
}
