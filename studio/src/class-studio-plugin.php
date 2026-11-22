<?php
/**
 * Starts Desk Studio. Keeps work off normal page loads:
 * classes load on demand, and the Studio screen and REST routes only exist when needed.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Plugin {

	private $services;

	public static function boot() {
		( new self() )->start();
	}

	public function start() {
		// Safety: Studio only runs on a local address. On any other host it does nothing.
		if ( ! Desk_Studio_Guard::is_local() ) {
			return;
		}

		$this->services = new Desk_Studio_Services();

		// New uploads go to uploads/desk/ (deploys never write into WordPress's folders on a server).
		( new Desk_Studio_Upload_Folder() )->register();

		add_filter( 'show_admin_bar', array( $this, 'hide_toolbar_in_preview' ) );
		( new Desk_Studio_Preview() )->register();
		$this->services->drafts()->register(); // only does something on the canvas page
		add_action( 'rest_api_init', array( $this, 'register_routes' ) );

		if ( is_admin() ) {
			( new Desk_Studio_Page() )->register();
		}
	}

	/**
	 * The preview inside Studio is the site without the WordPress toolbar.
	 */
	public function hide_toolbar_in_preview( $show ) {
		return isset( $_GET['desk-preview'] ) ? false : $show; // phpcs:ignore WordPress.Security.NonceVerification
	}

	public function register_routes() {
		$this->services->files()->routes();
		$this->services->build_api()->routes();
		$this->services->live_api()->routes();
		$this->services->library_api()->routes();
		$this->services->media()->routes();
		$this->services->deploy_api()->routes();
		$this->services->setup()->routes();
		$this->services->runtime_update()->routes();
	}
}
