<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Synchronisierung in kleinen Paketen (geringe Serverlast):
 *  - stündlicher WP-Cron prüft, ob Inhalte geändert wurden oder der Hub eine Synchronisierung anfordert
 *  - Änderungen werden über save_post/deleted_post erkannt (nur ein Flag, keine sofortige Übertragung)
 *  - große Websites werden über mehrere Cron-Läufe fortgesetzt
 */
class IHC_Sync {

	public static function init() {
		add_action( 'ihc_cron_tick', array( __CLASS__, 'cron_tick' ) );
		add_action( 'ihc_continue_sync', array( __CLASS__, 'continue_sync' ) );
		add_action( 'save_post', array( __CLASS__, 'mark_dirty' ), 10, 2 );
		add_action( 'deleted_post', array( __CLASS__, 'mark_dirty_simple' ) );
		add_action( 'trashed_post', array( __CLASS__, 'mark_dirty_simple' ) );
		if ( ! wp_next_scheduled( 'ihc_cron_tick' ) ) {
			wp_schedule_event( time() + 300, 'hourly', 'ihc_cron_tick' );
		}
	}

	public static function activate() {
		if ( ! wp_next_scheduled( 'ihc_cron_tick' ) ) {
			wp_schedule_event( time() + 300, 'hourly', 'ihc_cron_tick' );
		}
	}

	public static function deactivate() {
		wp_clear_scheduled_hook( 'ihc_cron_tick' );
		wp_clear_scheduled_hook( 'ihc_continue_sync' );
	}

	public static function mark_dirty( $post_id, $post ) {
		if ( wp_is_post_revision( $post_id ) || wp_is_post_autosave( $post_id ) ) {
			return;
		}
		if ( $post && in_array( $post->post_type, IHC_Collector::post_types(), true ) ) {
			$s = ihc_settings();
			if ( empty( $s['dirty'] ) ) {
				ihc_update_settings( array( 'dirty' => true ) );
			}
		}
	}

	public static function mark_dirty_simple() {
		ihc_update_settings( array( 'dirty' => true ) );
	}

	public static function cron_tick() {
		$s = ihc_settings();
		if ( empty( $s['connected'] ) ) {
			return;
		}
		$poll = IHC_Client::request( 'GET', 'poll', null, 10 );
		$requested = is_array( $poll ) && ! empty( $poll['sync_requested'] );
		if ( $requested || ! empty( $s['dirty'] ) ) {
			self::run( 0, 20 );
		}
	}

	public static function continue_sync( $offset ) {
		self::run( (int) $offset, 20 );
	}

	/**
	 * Überträgt Inhalte paketweise. Läuft höchstens $max_seconds und plant sich danach selbst fort.
	 */
	public static function run( $offset = 0, $max_seconds = 20 ) {
		$start   = microtime( true );
		$started = gmdate( 'c' );
		$sent    = 0;
		$changed = 0;
		do {
			$batch = IHC_Collector::query_ids( $offset, IHC_BATCH );
			$items = array();
			foreach ( $batch['ids'] as $id ) {
				$item = IHC_Collector::item( $id );
				if ( $item ) {
					$items[] = $item;
				}
			}
			$final = ( $offset + count( $batch['ids'] ) ) >= $batch['total'];
			$body  = array( 'items' => $items, 'final' => $final, 'sync_started' => $started );
			if ( $final ) {
				$body['all_ids'] = IHC_Collector::all_ids();
			}
			$res = IHC_Client::request( 'POST', 'sync', $body, 30 );
			if ( is_wp_error( $res ) ) {
				ihc_update_settings( array( 'last_error' => $res->get_error_message() ) );
				return $res;
			}
			$sent    += count( $items );
			$changed += isset( $res['changed'] ) ? (int) $res['changed'] + (int) $res['inserted'] : 0;
			$offset  += count( $batch['ids'] );
			if ( $final ) {
				ihc_update_settings( array(
					'last_sync'   => current_time( 'mysql' ),
					'last_result' => sprintf( '%d Inhalte übertragen, %d neu/geändert', $sent, $changed ),
					'last_error'  => '',
					'dirty'       => false,
				) );
				delete_transient( 'ihc_tasks_cache' );
				return array( 'sent' => $sent, 'changed' => $changed, 'done' => true );
			}
		} while ( microtime( true ) - $start < $max_seconds );
		// Fortsetzung im nächsten Cron-Lauf (schont den Server)
		wp_schedule_single_event( time() + 60, 'ihc_continue_sync', array( $offset ) );
		ihc_update_settings( array( 'last_result' => sprintf( '%d Inhalte übertragen – Fortsetzung läuft im Hintergrund', $sent ) ) );
		return array( 'sent' => $sent, 'changed' => $changed, 'done' => false );
	}
}
