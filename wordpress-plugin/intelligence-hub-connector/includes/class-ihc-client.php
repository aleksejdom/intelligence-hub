<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * HTTP-Client zum Intelligence Hub. Authentifizierung per individuellem Verbindungsschlüssel (Bearer).
 */
class IHC_Client {

	/**
	 * Prüft und normalisiert die Server-URL. HTTPS ist Pflicht (Ausnahme: localhost für Entwicklung).
	 */
	public static function normalize_server_url( $url ) {
		$url = esc_url_raw( trim( (string) $url ) );
		$url = untrailingslashit( $url );
		$parts = wp_parse_url( $url );
		if ( empty( $parts['host'] ) || empty( $parts['scheme'] ) ) {
			return new WP_Error( 'ihc_url', 'Bitte eine gültige Server-URL angeben (z. B. https://intellect-hub.ad-d.info).' );
		}
		$local = in_array( $parts['host'], array( 'localhost', '127.0.0.1' ), true );
		if ( 'https' !== $parts['scheme'] && ! $local ) {
			return new WP_Error( 'ihc_https', 'Aus Sicherheitsgründen ist nur eine HTTPS-Verbindung erlaubt.' );
		}
		return $parts['scheme'] . '://' . $parts['host'] . ( isset( $parts['port'] ) ? ':' . $parts['port'] : '' );
	}

	public static function request( $method, $path, $body = null, $timeout = 20 ) {
		$s = ihc_settings();
		if ( empty( $s['server_url'] ) || empty( $s['key'] ) ) {
			return new WP_Error( 'ihc_config', 'Server-URL und Verbindungsschlüssel fehlen.' );
		}
		$args = array(
			'method'      => $method,
			'timeout'     => $timeout,
			'redirection' => 0,
			'sslverify'   => true,
			'headers'     => array(
				'Authorization' => 'Bearer ' . $s['key'],
				'Accept'        => 'application/json',
				'User-Agent'    => 'IntelligenceHubConnector/' . IHC_VERSION . '; ' . home_url(),
			),
		);
		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json';
			$args['body'] = wp_json_encode( $body );
		}
		$res = wp_remote_request( $s['server_url'] . '/api/connector/v1/' . ltrim( $path, '/' ), $args );
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		$code = wp_remote_retrieve_response_code( $res );
		$data = json_decode( wp_remote_retrieve_body( $res ), true );
		if ( $code < 200 || $code >= 300 ) {
			$msg = is_array( $data ) && ! empty( $data['error'] ) ? $data['error'] : 'HTTP ' . $code;
			return new WP_Error( 'ihc_http_' . $code, $msg );
		}
		return is_array( $data ) ? $data : array();
	}
}
