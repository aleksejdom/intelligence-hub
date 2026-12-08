<?php
/**
 * Plugin Name:       Intelligence Hub Connector
 * Plugin URI:        https://intellect-hub.ad-d.info
 * Description:       Verbindet diese Website lesend mit dem Intelligence Hub (SEO & GEO). Überträgt Inhalts-Metadaten, zeigt offene SEO- und GEO-Aufgaben. Nimmt keine Änderungen an Inhalten vor.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Aleksej Domovec
 * License:           GPL-2.0-or-later
 * Text Domain:       intelligence-hub-connector
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'IHC_VERSION', '1.0.0' );
define( 'IHC_FILE', __FILE__ );
define( 'IHC_DIR', plugin_dir_path( __FILE__ ) );
define( 'IHC_OPTION', 'ihc_settings' );
define( 'IHC_BATCH', 100 );

require_once IHC_DIR . 'includes/class-ihc-client.php';
require_once IHC_DIR . 'includes/class-ihc-collector.php';
require_once IHC_DIR . 'includes/class-ihc-sync.php';
require_once IHC_DIR . 'includes/class-ihc-admin.php';

/**
 * Einstellungen lesen (nur interne Plugin-Option, keine fremden Plugin-Einstellungen).
 */
function ihc_settings() {
	$defaults = array(
		'server_url'   => '',
		'key'          => '',
		'connected'    => false,
		'last_sync'    => '',
		'last_result'  => '',
		'last_error'   => '',
		'dirty'        => true,
	);
	$s = get_option( IHC_OPTION, array() );
	return wp_parse_args( is_array( $s ) ? $s : array(), $defaults );
}

function ihc_update_settings( $changes ) {
	$s = array_merge( ihc_settings(), $changes );
	update_option( IHC_OPTION, $s, false ); // nicht autoloaden
	return $s;
}

register_activation_hook( __FILE__, array( 'IHC_Sync', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'IHC_Sync', 'deactivate' ) );

add_action( 'plugins_loaded', function () {
	IHC_Sync::init();
	if ( is_admin() ) {
		IHC_Admin::init();
	}
} );
