<?php
/**
 * Builds the Studio objects the first time they are asked for, and only once.
 * A normal visit to the site never creates any of them.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Desk_Studio_Services {

	private $objects = array();

	private function once( $key, $make ) {
		if ( ! isset( $this->objects[ $key ] ) ) {
			$this->objects[ $key ] = $make();
		}

		return $this->objects[ $key ];
	}

	public function compiler() {
		return $this->once( 'compiler', fn() => new Desk_Studio_Compiler() );
	}

	public function parts() {
		return $this->once( 'parts', fn() => new Desk_Studio_Parts() );
	}

	public function templates() {
		return $this->once( 'templates', fn() => new Desk_Studio_Templates() );
	}

	public function design() {
		return $this->once( 'design', fn() => new Desk_Studio_Design( $this->compiler(), $this->fonts(), new Desk_Studio_Text_Scale() ) );
	}

	public function fonts() {
		return $this->once( 'fonts', fn() => new Desk_Studio_Fonts() );
	}

	public function selection() {
		return $this->once( 'selection', fn() => new Desk_Studio_Selection() );
	}

	public function site_settings() {
		return $this->once( 'site_settings', fn() => new Desk_Studio_Site_Settings() );
	}

	public function helper() {
		return $this->once( 'helper', fn() => new Desk_Studio_Helper() );
	}

	public function drafts() {
		return $this->once( 'drafts', fn() => new Desk_Studio_Drafts() );
	}

	public function files() {
		return $this->once( 'files', fn() => new Desk_Studio_Files( $this->compiler(), $this->drafts() ) );
	}

	public function library() {
		return $this->once( 'library', fn() => new Desk_Studio_Library() );
	}

	public function library_api() {
		return $this->once( 'library_api', fn() => new Desk_Studio_Library_Api( $this->library(), $this->compiler() ) );
	}

	public function media() {
		return $this->once( 'media', fn() => new Desk_Studio_Media( $this->site_settings() ) );
	}

	public function live_api() {
		return $this->once( 'live_api', fn() => new Desk_Studio_Live_Api( $this->drafts(), $this->compiler() ) );
	}

	public function deploy() {
		return $this->once( 'deploy', fn() => new Desk_Studio_Deploy( new Desk_Studio_Git(), $this->compiler(), new Desk_Studio_Content_Export() ) );
	}

	public function setup() {
		return $this->once( 'setup', fn() => new Desk_Studio_Setup( $this->design(), $this->compiler(), $this->deploy(), new Desk_Studio_Git() ) );
	}

	public function runtime_update() {
		return $this->once( 'runtime_update', fn() => new Desk_Studio_Runtime_Update( new Desk_Studio_Git() ) );
	}

	public function deploy_api() {
		return $this->once( 'deploy_api', fn() => new Desk_Studio_Deploy_Api( $this->deploy() ) );
	}

	public function build_api() {
		return $this->once(
			'build_api',
			fn() => new Desk_Studio_Build_Api( $this->parts(), $this->compiler(), $this->design(), $this->templates(), $this->selection(), $this->site_settings(), $this->helper(), $this->fonts() )
		);
	}
}
