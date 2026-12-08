<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Liest Inhalte ausschließlich lesend aus. Überträgt nur Inhalts-Metadaten:
 * keine Passwörter, keine Benutzerlisten, keine E-Mail-Adressen, keine Plugin-Einstellungen.
 *
 * Integrationsstatus:
 *  - Gutenberg ............ unterstützt (Blöcke werden erkannt, Text aus post_content)
 *  - Elementor ............ unterstützt (Text aus _elementor_data, Editor-Link)
 *  - Bricks Builder ....... unterstützt (Text aus _bricks_page_content_2, Editor-Link)
 *  - Oxygen Builder ....... Classic (≤ 4.x) unterstützt (ct_builder_shortcodes/json); Oxygen 6 teilweise (_oxygen_data, generische Textextraktion)
 *  - ACF / ACF Pro ........ unterstützt (Text-, Textarea-, WYSIWYG-Felder inkl. Repeater/Gruppen/Flexible Content); Options-Seiten noch nicht
 *  - Yoast SEO ............ unterstützt (Title, Description, Fokus-Keyword, Canonical, noindex – Rohwerte inkl. Variablen)
 *  - Rank Math ............ unterstützt (Title, Description, Fokus-Keyword, Canonical, noindex)
 *  - SEOPress ............. unterstützt (Title, Description, Ziel-Keywords, Canonical, noindex)
 *  - Noch nicht unterstützt: WPML/Polylang-Sprachzuordnung, Elementor-Templates/Theme Builder, Bricks-Templates, ACF-Options-Seiten, Taxonomie-Archive
 */
class IHC_Collector {

	public static function integrations() {
		$oxygen = false;
		if ( defined( 'CT_VERSION' ) ) {
			$oxygen = 'classic ' . CT_VERSION;
		} elseif ( defined( '__BREAKDANCE_VERSION' ) && function_exists( 'Breakdance\\Themeless\\isOxygen' ) ) {
			$oxygen = 'oxygen6';
		} elseif ( defined( 'OXYGEN_VERSION' ) ) {
			$oxygen = OXYGEN_VERSION;
		}
		return array(
			'gutenberg' => function_exists( 'has_blocks' ),
			'elementor' => defined( 'ELEMENTOR_VERSION' ) ? ELEMENTOR_VERSION : false,
			'bricks'    => defined( 'BRICKS_VERSION' ) ? BRICKS_VERSION : false,
			'oxygen'    => $oxygen,
			'acf'       => defined( 'ACF_VERSION' ) ? ( defined( 'ACF_PRO' ) && ACF_PRO ? 'pro ' : '' ) . ACF_VERSION : false,
			'yoast'     => defined( 'WPSEO_VERSION' ) ? WPSEO_VERSION : false,
			'rankmath'  => defined( 'RANK_MATH_VERSION' ) ? RANK_MATH_VERSION : false,
			'seopress'  => defined( 'SEOPRESS_VERSION' ) ? SEOPRESS_VERSION : false,
		);
	}

	/** Öffentliche Inhaltstypen inkl. Custom Post Types (ohne Medien). */
	public static function post_types() {
		$types = get_post_types( array( 'public' => true ), 'names' );
		unset( $types['attachment'] );
		// Bekannte Template-Typen von Pagebuildern ausschließen
		foreach ( array( 'elementor_library', 'bricks_template', 'ct_template', 'oxy_user_library', 'breakdance_template' ) as $t ) {
			unset( $types[ $t ] );
		}
		return array_values( apply_filters( 'ihc_post_types', $types ) );
	}

	public static function query_ids( $offset, $limit ) {
		$q = new WP_Query( array(
			'post_type'              => self::post_types(),
			'post_status'            => 'publish',
			'posts_per_page'         => $limit,
			'offset'                 => $offset,
			'orderby'                => 'ID',
			'order'                  => 'ASC',
			'fields'                 => 'ids',
			'no_found_rows'          => false,
			'update_post_term_cache' => false,
			'has_password'           => false,
		) );
		return array( 'ids' => array_map( 'intval', $q->posts ), 'total' => (int) $q->found_posts );
	}

	public static function all_ids() {
		$q = new WP_Query( array(
			'post_type'      => self::post_types(),
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'fields'         => 'ids',
			'has_password'   => false,
			'no_found_rows'  => true,
		) );
		return array_map( 'intval', $q->posts );
	}

	public static function item( $post_id ) {
		$post = get_post( $post_id );
		if ( ! $post ) {
			return null;
		}
		$builder = self::builder( $post );
		$text    = self::builder_text( $post, $builder );
		$seo     = self::seo( $post_id );
		$acf     = self::acf( $post_id );
		$all     = trim( $text . ' ' . $acf['text'] );
		$author  = get_the_author_meta( 'display_name', $post->post_author ); // nur Anzeigename, keine E-Mail/Login
		$words   = $all ? count( preg_split( '/\s+/u', $all, -1, PREG_SPLIT_NO_EMPTY ) ) : 0;
		return array(
			'id'               => (int) $post->ID,
			'type'             => $post->post_type,
			'status'           => $post->post_status,
			'url'              => get_permalink( $post ),
			'title'            => html_entity_decode( get_the_title( $post ), ENT_QUOTES, 'UTF-8' ),
			'author'           => $author ? $author : null,
			'modified_gmt'     => mysql2date( 'Y-m-d\TH:i:s\Z', $post->post_modified_gmt, false ),
			'builder'          => $builder,
			'seo'              => $seo,
			'acf_fields'       => $acf['count'],
			'word_count'       => $words,
			'content_hash'     => md5( $post->post_title . '|' . $all . '|' . wp_json_encode( $seo ) ),
			'edit_url'         => admin_url( 'post.php?post=' . $post->ID . '&action=edit' ),
			'builder_edit_url' => self::builder_edit_url( $post, $builder ),
		);
	}

	public static function builder( $post ) {
		$id = $post->ID;
		if ( defined( 'ELEMENTOR_VERSION' ) && 'builder' === get_post_meta( $id, '_elementor_edit_mode', true ) ) {
			return 'elementor';
		}
		if ( defined( 'BRICKS_VERSION' ) && get_post_meta( $id, '_bricks_page_content_2', true ) ) {
			return 'bricks';
		}
		if ( get_post_meta( $id, 'ct_builder_shortcodes', true ) || get_post_meta( $id, 'ct_builder_json', true ) ) {
			return 'oxygen';
		}
		if ( get_post_meta( $id, '_oxygen_data', true ) || get_post_meta( $id, '_breakdance_data', true ) ) {
			return 'oxygen6';
		}
		if ( function_exists( 'has_blocks' ) && has_blocks( $post->post_content ) ) {
			return 'gutenberg';
		}
		return 'classic';
	}

	/** Extrahiert lesbaren Text, ohne the_content-Filter auszuführen (geringe Serverlast, keine Seiteneffekte). */
	public static function builder_text( $post, $builder ) {
		$id = $post->ID;
		switch ( $builder ) {
			case 'elementor':
				$data = json_decode( (string) get_post_meta( $id, '_elementor_data', true ), true );
				return self::strings_from( $data, array( 'editor', 'title', 'text', 'description', 'html', 'tab_content', 'tab_title', 'item_description', 'testimonial_content' ) );
			case 'bricks':
				$data = get_post_meta( $id, '_bricks_page_content_2', true );
				return self::strings_from( $data, array( 'text', 'content', 'title', 'label', 'description' ) );
			case 'oxygen':
				$sc = (string) get_post_meta( $id, 'ct_builder_shortcodes', true );
				if ( $sc ) {
					return self::clean( preg_replace( '/\[[^\]]*\]/', ' ', $sc ) );
				}
				$json = json_decode( (string) get_post_meta( $id, 'ct_builder_json', true ), true );
				return self::strings_from( $json, array( 'ct_content', 'text', 'content' ) );
			case 'oxygen6':
				$raw = get_post_meta( $id, '_oxygen_data', true );
				if ( ! $raw ) {
					$raw = get_post_meta( $id, '_breakdance_data', true );
				}
				$data = is_string( $raw ) ? json_decode( $raw, true ) : $raw;
				if ( is_array( $data ) && isset( $data['tree_json_string'] ) ) {
					$data = json_decode( $data['tree_json_string'], true );
				}
				return self::strings_from( $data, array( 'text', 'content', 'title', 'html', 'value' ) );
			default:
				return self::clean( strip_shortcodes( $post->post_content ) );
		}
	}

	private static function strings_from( $data, $keys ) {
		$out = array();
		$walk = function ( $node ) use ( &$walk, &$out, $keys ) {
			if ( ! is_array( $node ) ) {
				return;
			}
			foreach ( $node as $k => $v ) {
				if ( is_string( $v ) && in_array( (string) $k, $keys, true ) && strlen( $v ) > 1 ) {
					$out[] = $v;
				} elseif ( is_array( $v ) ) {
					$walk( $v );
				}
			}
		};
		$walk( $data );
		return self::clean( implode( ' ', $out ) );
	}

	private static function clean( $html ) {
		$t = wp_strip_all_tags( (string) $html );
		$t = html_entity_decode( $t, ENT_QUOTES, 'UTF-8' );
		return trim( preg_replace( '/\s+/u', ' ', $t ) );
	}

	public static function seo( $id ) {
		if ( defined( 'WPSEO_VERSION' ) ) {
			return array(
				'plugin'        => 'yoast',
				'title'         => self::meta( $id, '_yoast_wpseo_title' ),
				'description'   => self::meta( $id, '_yoast_wpseo_metadesc' ),
				'focus_keyword' => self::meta( $id, '_yoast_wpseo_focuskw' ),
				'canonical'     => self::meta( $id, '_yoast_wpseo_canonical' ),
				'noindex'       => '1' === (string) get_post_meta( $id, '_yoast_wpseo_meta-robots-noindex', true ),
			);
		}
		if ( defined( 'RANK_MATH_VERSION' ) ) {
			$robots = get_post_meta( $id, 'rank_math_robots', true );
			return array(
				'plugin'        => 'rankmath',
				'title'         => self::meta( $id, 'rank_math_title' ),
				'description'   => self::meta( $id, 'rank_math_description' ),
				'focus_keyword' => self::meta( $id, 'rank_math_focus_keyword' ),
				'canonical'     => self::meta( $id, 'rank_math_canonical_url' ),
				'noindex'       => is_array( $robots ) && in_array( 'noindex', $robots, true ),
			);
		}
		if ( defined( 'SEOPRESS_VERSION' ) ) {
			return array(
				'plugin'        => 'seopress',
				'title'         => self::meta( $id, '_seopress_titles_title' ),
				'description'   => self::meta( $id, '_seopress_titles_desc' ),
				'focus_keyword' => self::meta( $id, '_seopress_analysis_target_kw' ),
				'canonical'     => self::meta( $id, '_seopress_robots_canonical' ),
				'noindex'       => 'yes' === (string) get_post_meta( $id, '_seopress_robots_index', true ),
			);
		}
		return null;
	}

	private static function meta( $id, $key ) {
		$v = get_post_meta( $id, $key, true );
		return is_string( $v ) && '' !== $v ? mb_substr( $v, 0, 1000 ) : null;
	}

	/** ACF: zählt Felder und extrahiert nur Textinhalte (keine E-Mail-, Passwort-, Benutzer- oder Link-Felder). */
	public static function acf( $id ) {
		if ( ! function_exists( 'get_field_objects' ) ) {
			return array( 'count' => null, 'text' => '' );
		}
		$fields = get_field_objects( $id, false );
		if ( ! is_array( $fields ) ) {
			return array( 'count' => 0, 'text' => '' );
		}
		$texts = array();
		$allowed = array( 'text', 'textarea', 'wysiwyg' );
		$walk = function ( $field_def, $value ) use ( &$walk, &$texts, $allowed ) {
			$type = isset( $field_def['type'] ) ? $field_def['type'] : '';
			if ( in_array( $type, $allowed, true ) && is_string( $value ) ) {
				$texts[] = $value;
			} elseif ( in_array( $type, array( 'repeater', 'group', 'flexible_content' ), true ) && is_array( $value ) ) {
				$subs = isset( $field_def['sub_fields'] ) ? $field_def['sub_fields'] : array();
				if ( 'flexible_content' === $type && ! empty( $field_def['layouts'] ) ) {
					foreach ( $field_def['layouts'] as $layout ) {
						$subs = array_merge( $subs, isset( $layout['sub_fields'] ) ? $layout['sub_fields'] : array() );
					}
				}
				$by_key = array();
				foreach ( $subs as $sf ) {
					$by_key[ $sf['key'] ] = $sf;
					$by_key[ $sf['name'] ] = $sf;
				}
				$rows = 'group' === $type ? array( $value ) : $value;
				foreach ( $rows as $row ) {
					if ( ! is_array( $row ) ) {
						continue;
					}
					foreach ( $row as $k => $v ) {
						if ( isset( $by_key[ $k ] ) ) {
							$walk( $by_key[ $k ], $v );
						}
					}
				}
			}
		};
		foreach ( $fields as $f ) {
			$walk( $f, isset( $f['value'] ) ? $f['value'] : null );
		}
		return array( 'count' => count( $fields ), 'text' => self::clean( implode( ' ', $texts ) ) );
	}

	public static function builder_edit_url( $post, $builder ) {
		$permalink = get_permalink( $post );
		switch ( $builder ) {
			case 'elementor':
				return admin_url( 'post.php?post=' . $post->ID . '&action=elementor' );
			case 'bricks':
				return add_query_arg( 'bricks', 'run', $permalink );
			case 'oxygen':
				return add_query_arg( 'ct_builder', 'true', $permalink );
			case 'oxygen6':
				return admin_url( 'admin.php?page=oxygen_builder&id=' . $post->ID ); // Oxygen 6: Pfad kann je nach Version abweichen
			default:
				return null;
		}
	}
}
