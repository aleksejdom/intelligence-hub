<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Admin-Oberfläche unter Werkzeuge → Intelligence Hub. Nur für Administratoren (manage_options).
 * Alle Aktionen laufen über admin-post.php mit Nonce-Prüfung.
 */
class IHC_Admin {

	const CAP  = 'manage_options';
	const SLUG = 'intelligence-hub';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_post_ihc_action', array( __CLASS__, 'handle' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( IHC_FILE ), array( __CLASS__, 'links' ) );
	}

	public static function links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( self::url() ) . '">Einstellungen</a>' );
		return $links;
	}

	public static function url( $args = array() ) {
		return add_query_arg( array_merge( array( 'page' => self::SLUG ), $args ), admin_url( 'tools.php' ) );
	}

	public static function menu() {
		add_management_page( 'Intelligence Hub', 'Intelligence Hub', self::CAP, self::SLUG, array( __CLASS__, 'render' ) );
	}

	private static function redirect( $type, $msg, $tab = 'connection' ) {
		set_transient( 'ihc_notice_' . get_current_user_id(), array( 'type' => $type, 'msg' => $msg ), 60 );
		wp_safe_redirect( self::url( array( 'tab' => $tab ) ) );
		exit;
	}

	public static function handle() {
		if ( ! current_user_can( self::CAP ) ) {
			wp_die( 'Keine Berechtigung.', 403 );
		}
		check_admin_referer( 'ihc_action' );
		$do = isset( $_POST['ihc_do'] ) ? sanitize_key( wp_unslash( $_POST['ihc_do'] ) ) : '';

		if ( 'save' === $do ) {
			$url = IHC_Client::normalize_server_url( isset( $_POST['server_url'] ) ? wp_unslash( $_POST['server_url'] ) : '' );
			if ( is_wp_error( $url ) ) {
				self::redirect( 'error', $url->get_error_message() );
			}
			$changes = array( 'server_url' => $url );
			$key = isset( $_POST['key'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['key'] ) ) ) : '';
			if ( '' !== $key ) {
				if ( ! preg_match( '/^ihc_[A-Za-z0-9_-]{20,100}$/', $key ) ) {
					self::redirect( 'error', 'Der Verbindungsschlüssel hat ein ungültiges Format.' );
				}
				$changes['key'] = $key;
				$changes['connected'] = false;
			}
			ihc_update_settings( $changes );
			self::redirect( 'success', 'Einstellungen gespeichert. Jetzt „Verbindung testen“ und „Verbindung herstellen“.' );
		}

		if ( 'test' === $do ) {
			$r = IHC_Client::request( 'POST', 'test', array( 'site_url' => home_url() ) );
			if ( is_wp_error( $r ) ) {
				self::redirect( 'error', 'Verbindungstest fehlgeschlagen: ' . $r->get_error_message() );
			}
			if ( isset( $r['host_match'] ) && false === $r['host_match'] ) {
				$allowed = ! empty( $r['allowed_hosts'] ) ? implode( ', ', (array) $r['allowed_hosts'] ) : $r['url'];
				self::redirect( 'warning', sprintf( 'Schlüssel gültig für „%s“ (%s), aber diese WordPress-Installation meldet die Adresse %s. Erlaubt sind: %s. Lösung: im Intelligence Hub unter „Kunden & Websites“ → Website bearbeiten → „Zusätzliche WordPress-Adressen“ den Host %s eintragen – oder unter Einstellungen → Allgemein die Website-Adresse korrigieren.', $r['site'], $r['url'], home_url(), $allowed, wp_parse_url( home_url(), PHP_URL_HOST ) ) );
			}
			self::redirect( 'success', sprintf( 'Verbindung erfolgreich: Schlüssel gehört zu „%s“.', $r['site'] ) );
		}

		if ( 'connect' === $do ) {
			global $wp_version;
			$r = IHC_Client::request( 'POST', 'connect', array(
				'site_url'       => home_url(),
				'wp_version'     => (string) $wp_version,
				'php_version'    => PHP_VERSION,
				'plugin_version' => IHC_VERSION,
				'integrations'   => IHC_Collector::integrations(),
				'post_types'     => IHC_Collector::post_types(),
			) );
			if ( is_wp_error( $r ) ) {
				self::redirect( 'error', 'Verbindung fehlgeschlagen: ' . $r->get_error_message() );
			}
			ihc_update_settings( array( 'connected' => true, 'dirty' => true ) );
			$sync = IHC_Sync::run( 0, 20 );
			if ( is_wp_error( $sync ) ) {
				self::redirect( 'warning', 'Verbunden, aber die erste Synchronisierung schlug fehl: ' . $sync->get_error_message() );
			}
			self::redirect( 'success', 'Verbunden mit „' . $r['site'] . '“. ' . ihc_settings()['last_result'] );
		}

		if ( 'disconnect' === $do ) {
			IHC_Client::request( 'POST', 'disconnect', array() ); // Fehler ignorieren – lokal trotzdem trennen
			ihc_update_settings( array( 'connected' => false, 'key' => '', 'last_error' => '' ) );
			delete_transient( 'ihc_tasks_cache' );
			wp_clear_scheduled_hook( 'ihc_continue_sync' );
			self::redirect( 'success', 'Verbindung getrennt und Schlüssel entfernt.' );
		}

		if ( 'sync' === $do ) {
			$r = IHC_Sync::run( 0, 25 );
			if ( is_wp_error( $r ) ) {
				self::redirect( 'error', 'Synchronisierung fehlgeschlagen: ' . $r->get_error_message() );
			}
			self::redirect( 'success', ihc_settings()['last_result'] );
		}

		if ( 'refresh_tasks' === $do ) {
			delete_transient( 'ihc_tasks_cache' );
			self::redirect( 'success', 'Aufgaben neu geladen.', 'tasks' );
		}
		self::redirect( 'error', 'Unbekannte Aktion.' );
	}

	private static function button( $do, $label, $primary = false, $confirm = '' ) {
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline-block;margin-right:6px">';
		wp_nonce_field( 'ihc_action' );
		echo '<input type="hidden" name="action" value="ihc_action"><input type="hidden" name="ihc_do" value="' . esc_attr( $do ) . '">';
		$onclick = $confirm ? ' onclick="return confirm(\'' . esc_js( $confirm ) . '\')"' : '';
		echo '<button type="submit" class="button' . ( $primary ? ' button-primary' : '' ) . '"' . $onclick . '>' . esc_html( $label ) . '</button></form>'; // phpcs:ignore
	}

	public static function render() {
		if ( ! current_user_can( self::CAP ) ) {
			return;
		}
		$s   = ihc_settings();
		$tab = isset( $_GET['tab'] ) ? sanitize_key( wp_unslash( $_GET['tab'] ) ) : 'connection'; // phpcs:ignore WordPress.Security.NonceVerification
		$notice = get_transient( 'ihc_notice_' . get_current_user_id() );
		delete_transient( 'ihc_notice_' . get_current_user_id() );
		echo '<div class="wrap"><h1>Intelligence Hub Connector</h1>';
		echo '<p style="max-width:780px;color:#50575e">Verbindet diese Website <strong>nur lesend</strong> mit dem Intelligence Hub (SEO &amp; GEO). Übertragen werden Inhalts-Metadaten (IDs, URLs, Titel, Änderungsdatum, Autor-Anzeigename, SEO-Metadaten, Textumfang). Es werden keine Inhalte verändert, keine Passwörter, Benutzerlisten oder Plugin-Einstellungen übertragen.</p>';
		if ( $notice ) {
			echo '<div class="notice notice-' . esc_attr( $notice['type'] ) . ' is-dismissible"><p>' . esc_html( $notice['msg'] ) . '</p></div>';
		}
		echo '<nav class="nav-tab-wrapper">';
		foreach ( array( 'connection' => 'Verbindung', 'tasks' => 'Offene Aufgaben', 'integrations' => 'Integrationen' ) as $k => $l ) {
			echo '<a class="nav-tab' . ( $tab === $k ? ' nav-tab-active' : '' ) . '" href="' . esc_url( self::url( array( 'tab' => $k ) ) ) . '">' . esc_html( $l ) . '</a>';
		}
		echo '</nav><div style="margin-top:16px">';
		if ( 'tasks' === $tab ) {
			self::render_tasks( $s );
		} elseif ( 'integrations' === $tab ) {
			self::render_integrations();
		} else {
			self::render_connection( $s );
		}
		echo '</div></div>';
	}

	private static function render_connection( $s ) {
		$status = $s['connected'] ? '<span style="color:#008a20">● Verbunden</span>' : ( $s['key'] ? '<span style="color:#996800">● Schlüssel hinterlegt, nicht verbunden</span>' : '<span style="color:#646970">● Nicht verbunden</span>' );
		echo '<table class="form-table" role="presentation"><tbody>';
		echo '<tr><th>Adresse dieser Website</th><td><code>' . esc_html( home_url() ) . '</code><p class="description">Muss im Intelligence Hub als Website-URL oder als zusätzliche WordPress-Adresse hinterlegt sein.</p></td></tr>';
		echo '<tr><th>Verbindungsstatus</th><td>' . wp_kses_post( $status ) . '</td></tr>';
		echo '<tr><th>Letzte Synchronisierung</th><td>' . esc_html( $s['last_sync'] ? $s['last_sync'] : '–' ) . ( $s['last_result'] ? '<br><span class="description">' . esc_html( $s['last_result'] ) . '</span>' : '' ) . '</td></tr>';
		if ( $s['last_error'] ) {
			echo '<tr><th>Letzter Fehler</th><td style="color:#d63638">' . esc_html( $s['last_error'] ) . '</td></tr>';
		}
		echo '<tr><th>Änderungen ausstehend</th><td>' . ( $s['dirty'] ? 'ja – werden beim nächsten stündlichen Abgleich übertragen' : 'nein' ) . '</td></tr>';
		echo '</tbody></table>';

		echo '<h2>Zugangsdaten</h2><form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		wp_nonce_field( 'ihc_action' );
		echo '<input type="hidden" name="action" value="ihc_action"><input type="hidden" name="ihc_do" value="save">';
		echo '<table class="form-table" role="presentation"><tbody>';
		echo '<tr><th><label for="ihc_url">Intelligence-Hub-Server-URL</label></th><td><input id="ihc_url" name="server_url" type="url" class="regular-text" placeholder="https://intellect-hub.ad-d.info" value="' . esc_attr( $s['server_url'] ) . '" required><p class="description">Nur HTTPS.</p></td></tr>';
		$hint = $s['key'] ? 'Gespeichert (' . esc_html( substr( $s['key'], 0, 10 ) ) . '…). Leer lassen, um ihn beizubehalten.' : 'Im Intelligence Hub unter „WordPress-Verbindungen“ erzeugen.';
		echo '<tr><th><label for="ihc_key">Verbindungsschlüssel</label></th><td><input id="ihc_key" name="key" type="password" class="regular-text" autocomplete="new-password" placeholder="ihc_…"><p class="description">' . wp_kses_post( $hint ) . '</p></td></tr>';
		echo '</tbody></table>';
		submit_button( 'Speichern', 'secondary', 'submit', false );
		echo '</form><hr style="margin:20px 0">';
		echo '<p>';
		self::button( 'test', 'Verbindung testen' );
		self::button( 'connect', 'Verbindung herstellen', true );
		if ( $s['connected'] ) {
			self::button( 'sync', 'Jetzt synchronisieren' );
		}
		if ( $s['key'] ) {
			self::button( 'disconnect', 'Verbindung trennen', false, 'Verbindung trennen und Schlüssel löschen?' );
		}
		echo '</p>';
	}

	private static function render_tasks( $s ) {
		if ( ! $s['connected'] ) {
			echo '<p>Bitte zuerst die Verbindung herstellen.</p>';
			return;
		}
		$data = get_transient( 'ihc_tasks_cache' );
		if ( false === $data ) {
			$data = IHC_Client::request( 'GET', 'tasks', null, 15 );
			if ( ! is_wp_error( $data ) ) {
				set_transient( 'ihc_tasks_cache', $data, 10 * MINUTE_IN_SECONDS );
			}
		}
		if ( is_wp_error( $data ) ) {
			echo '<div class="notice notice-error"><p>' . esc_html( $data->get_error_message() ) . '</p></div>';
			return;
		}
		echo '<p>';
		self::button( 'refresh_tasks', 'Aktualisieren' );
		echo '<span class="description">Offene SEO- und GEO-Aufgaben aus dem Intelligence Hub (Zwischenspeicher 10 Minuten). Die Umsetzung erfolgt durch dich – das Plugin ändert nichts.</span></p>';
		$tasks = isset( $data['tasks'] ) ? $data['tasks'] : array();
		if ( ! $tasks ) {
			echo '<p>Keine offenen Aufgaben. 🎉</p>';
			return;
		}
		$prio = array( 'high' => 'Hoch', 'medium' => 'Mittel', 'low' => 'Niedrig' );
		echo '<table class="widefat striped"><thead><tr><th>Priorität</th><th>Modul</th><th>Seite</th><th>Problem</th><th>Empfehlung</th><th></th></tr></thead><tbody>';
		foreach ( $tasks as $t ) {
			$post_id = ! empty( $t['wp_id'] ) ? (int) $t['wp_id'] : ( ! empty( $t['url'] ) ? url_to_postid( $t['url'] ) : 0 );
			$edit    = $post_id ? get_edit_post_link( $post_id ) : '';
			echo '<tr>';
			echo '<td>' . esc_html( isset( $prio[ $t['priority'] ] ) ? $prio[ $t['priority'] ] : $t['priority'] ) . '</td>';
			echo '<td>' . esc_html( strtoupper( $t['module'] ) ) . '</td>';
			echo '<td>' . ( $t['url'] ? '<a href="' . esc_url( $t['url'] ) . '" target="_blank" rel="noopener">' . esc_html( wp_parse_url( $t['url'], PHP_URL_PATH ) ? wp_parse_url( $t['url'], PHP_URL_PATH ) : '/' ) . '</a>' : 'Website-weit' ) . '</td>';
			echo '<td><strong>' . esc_html( $t['problem'] ) . '</strong>' . ( $t['element'] ? '<br><code style="font-size:11px">' . esc_html( mb_substr( $t['element'], 0, 120 ) ) . '</code>' : '' ) . ( $t['keyword'] ? '<br>Keyword: ' . esc_html( $t['keyword'] ) : '' ) . '</td>';
			echo '<td>' . esc_html( $t['recommendation'] ) . '</td>';
			echo '<td>' . ( $edit ? '<a class="button button-small" href="' . esc_url( $edit ) . '">Bearbeiten</a>' : '' ) . '</td>';
			echo '</tr>';
		}
		echo '</tbody></table>';
	}

	private static function render_integrations() {
		$i = IHC_Collector::integrations();
		$rows = array(
			'gutenberg' => array( 'Gutenberg', 'Blöcke erkannt, Text aus Beitragsinhalt.' ),
			'elementor' => array( 'Elementor', 'Text aus Elementor-Daten, direkter Editor-Link. Theme-Builder-Vorlagen: noch nicht unterstützt.' ),
			'bricks'    => array( 'Bricks Builder', 'Text aus Bricks-Inhalten, direkter Builder-Link. Bricks-Templates: noch nicht unterstützt.' ),
			'oxygen'    => array( 'Oxygen Builder', 'Oxygen Classic (≤ 4.x) unterstützt. Oxygen 6: teilweise (generische Textextraktion, Builder-Link kann abweichen).' ),
			'acf'       => array( 'ACF / ACF Pro', 'Text-, Textarea- und WYSIWYG-Felder inkl. Repeater, Gruppen, Flexible Content. Options-Seiten: noch nicht unterstützt.' ),
			'yoast'     => array( 'Yoast SEO', 'Title, Description, Fokus-Keyword, Canonical, noindex (Rohwerte inkl. Variablen).' ),
			'rankmath'  => array( 'Rank Math', 'Title, Description, Fokus-Keyword, Canonical, noindex.' ),
			'seopress'  => array( 'SEOPress', 'Title, Description, Ziel-Keywords, Canonical, noindex.' ),
		);
		echo '<table class="widefat striped" style="max-width:900px"><thead><tr><th>Integration</th><th>Status auf dieser Website</th><th>Umfang</th></tr></thead><tbody>';
		foreach ( $rows as $k => $r ) {
			$v = $i[ $k ];
			echo '<tr><td><strong>' . esc_html( $r[0] ) . '</strong></td><td>' . ( $v ? '<span style="color:#008a20">erkannt' . ( is_string( $v ) ? ' (' . esc_html( $v ) . ')' : '' ) . '</span>' : '<span style="color:#646970">nicht aktiv</span>' ) . '</td><td>' . esc_html( $r[1] ) . '</td></tr>';
		}
		echo '</tbody></table>';
		echo '<p class="description" style="margin-top:12px">Erfasste Inhaltstypen: ' . esc_html( implode( ', ', IHC_Collector::post_types() ) ) . '. Noch nicht unterstützt: WPML/Polylang-Sprachzuordnung, Taxonomie-Archive.</p>';
	}
}
