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

	public function components() {
		return $this->once( 'components', fn() => new Desk_Studio_Components() );
	}

	public function templates() {
		return $this->once( 'templates', fn() => new Desk_Studio_Templates() );
	}

	public function design() {
		return $this->once( 'design', fn() => new Desk_Studio_Design( $this->compiler() ) );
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

	public function live_api() {
		return $this->once( 'live_api', fn() => new Desk_Studio_Live_Api( $this->drafts(), $this->compiler() ) );
	}

	public function build_api() {
		return $this->once(
			'build_api',
			fn() => new Desk_Studio_Build_Api( $this->components(), $this->compiler(), $this->design(), $this->templates(), $this->selection(), $this->site_settings(), $this->helper() )
		);
	}
}
