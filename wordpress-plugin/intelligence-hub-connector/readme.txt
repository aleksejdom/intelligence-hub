=== Intelligence Hub Connector ===
Contributors: aleksejdom
Tags: seo, geo, audit, connector
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Stable tag: 1.0.1
License: GPLv2 or later

Verbindet eine WordPress-Website lesend mit dem Intelligence Hub (SEO & GEO).

== Beschreibung ==

Ein Plugin für SEO und GEO. Die zentrale Analyse läuft im Intelligence Hub; das Plugin ist nur die Schnittstelle.

* Liest Seiten, Beiträge und Custom Post Types (nur veröffentlichte, nicht passwortgeschützte Inhalte)
* Überträgt WordPress-IDs, URLs, Titel, Änderungsdatum, Autor-Anzeigename, SEO-Metadaten (Yoast, Rank Math, SEOPress), ACF-Textumfang, Builder-Typ und Editor-Links
* Erkennt Änderungen über einen Inhalts-Hash
* Zeigt offene SEO- und GEO-Aufgaben mit direktem Link in den Editor
* Unterstützt Gutenberg, Elementor, Bricks, Oxygen (Classic; Oxygen 6 teilweise), ACF / ACF Pro

Sicherheit:

* Nur Lesezugriff, keine automatischen Änderungen, keine Schreibrechte erforderlich
* Individueller, widerrufbarer Verbindungsschlüssel pro Website (im Hub nur als Hash gespeichert)
* Nur HTTPS-Verbindungen zum Hub, TLS-Zertifikatsprüfung aktiv
* Keine Passwörter, Benutzerlisten, E-Mail-Adressen oder Plugin-Einstellungen werden übertragen
* Das Plugin registriert keine öffentlichen Endpunkte; es sendet Daten aktiv an den Hub (Push)
* Geringe Serverlast: stündlicher Abgleich nur bei Änderungen, Pakete à 100 Inhalte, Fortsetzung über WP-Cron

== Installation ==

1. ZIP unter Plugins → Installieren → Plugin hochladen installieren und aktivieren.
2. Im Intelligence Hub unter „WordPress-Verbindungen“ einen Schlüssel für die Website erzeugen.
3. In WordPress unter Werkzeuge → Intelligence Hub die Server-URL und den Schlüssel eintragen, speichern.
4. „Verbindung testen“, dann „Verbindung herstellen“.

== Changelog ==

= 1.0.1 =
* Zeigt die erkannte WordPress-Adresse an und erklärt Adressabweichungen; unterstützt zusätzliche erlaubte Adressen im Hub.

= 1.0.0 =
* Erste Version.
