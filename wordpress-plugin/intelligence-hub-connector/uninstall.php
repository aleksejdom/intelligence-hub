<?php
// Entfernt ausschließlich die eigenen Plugin-Daten.
if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}
delete_option( 'ihc_settings' );
delete_transient( 'ihc_tasks_cache' );
wp_clear_scheduled_hook( 'ihc_cron_tick' );
wp_clear_scheduled_hook( 'ihc_continue_sync' );
