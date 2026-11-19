<?php
/**
 * Plugin Name: Desk Studio
 * Version: 0.11.0
 * Description: Local-only visual studio for building the site. Never deploy this plugin.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'DESK_STUDIO_DIR', __DIR__ . '/' );
define( 'DESK_STUDIO_URL', plugin_dir_url( __FILE__ ) );
define( 'DESK_STUDIO_VERSION', '0.11.0' );

require_once DESK_STUDIO_DIR . 'src/class-studio-loader.php';

Desk_Studio_Loader::register();
Desk_Studio_Plugin::boot();
