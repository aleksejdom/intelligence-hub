# Intelligence Hub – SEO & GEO

Internes Werkzeug für SEO- und GEO-Analysen von Kundenwebsites. Läuft auf Coolify (Hetzner), Daten in PostgreSQL.
Keine KI-Textgenerierung: Der Hub zeigt **was wo** zu optimieren ist – die Umsetzung erfolgt manuell.

- Live: https://intellect-hub.ad-d.info
- Coolify-Projekt: **Intelligence Hub**
- WordPress-Plugin: `wordpress-plugin/intelligence-hub-connector` (ZIP-Download in der App unter *WordPress-Verbindungen*)

## Architektur

| Teil | Technik |
|---|---|
| Backend | Node.js 22, Fastify 5, Zod-Validierung |
| Datenbank | PostgreSQL 16 (alle Daten, inkl. Job-Queue) – kein Redis nötig |
| Hintergrundjobs | eigene Postgres-Queue (`FOR UPDATE SKIP LOCKED`), Wiederholung mit Backoff, Hänger-Erkennung, Scheduler mit Advisory-Lock |
| Frontend | React 19, Vite, Tailwind CSS 4, Lucide Icons (im selben Container ausgeliefert) |
| Externe Daten | DataForSEO (SERP Standard-Queue, Labs, Keywords Data, AI Optimization) |

```
server/src/
  index.js            Fastify-App, Sicherheitsheader, Static-Auslieferung, Health
  lib/                config, db+Migrationen, Sicherheit (scrypt, AES-GCM), SSRF-geschützter Fetch, Logging
  routes/             auth.js (Login/Sessions) · api.js (App-API) · connector.js (WordPress-Plugin-API)
  services/           crawler, audit (SEO-Aufgaben), geo (+geoSignals, geoProviders), keywords, rankings, dataforseo, budget, settings
  jobs/               queue.js, handlers.js (Jobs + Scheduler)
server/migrations/    SQL-Migrationen (werden beim Start automatisch angewendet)
web/                  React-Frontend
wordpress-plugin/     Intelligence Hub Connector
```

## Umgebungsvariablen

| Variable | Pflicht | Beschreibung |
|---|---|---|
| `DATABASE_URL` | ja | PostgreSQL-URL (Coolify: interne URL der DB-Ressource) |
| `APP_SECRET` | ja | ≥ 32 Zeichen zufällig. Verschlüsselt gespeicherte API-Zugangsdaten, signiert Cookies. **Nicht ändern** (sonst sind gespeicherte DataForSEO-Zugangsdaten unlesbar und alle Sitzungen ungültig). |
| `ADMIN_EMAIL` / `ADMIN_INITIAL_PASSWORD` | beim ersten Start | Legt den Administrator an, wenn noch kein Benutzer existiert. Danach Passwort in der App ändern. |
| `NODE_ENV` | ja | `production` (aktiviert Secure-Cookies, HSTS, deaktiviert Test-Ausnahmen) |
| `PUBLIC_URL` | empfohlen | `https://intellect-hub.ad-d.info` |
| `DATAFORSEO_LOGIN` / `DATAFORSEO_PASSWORD` | optional | Alternativ verschlüsselt unter *Einstellungen → API-Zugangsdaten*. Umgebungsvariablen haben Vorrang. |
| `MONTHLY_BUDGET_USD` | optional | Startwert SEO-Budget (Standard 10). Danach in der App änderbar. |
| `SESSION_HOURS` | optional | Sitzungsdauer (gleitend), Standard 12 |
| `WORKER_CONCURRENCY` | optional | parallele Hintergrundjobs, Standard 2 |
| `ENABLE_SCHEDULER` | optional | `true` (wöchentliches Tracking, Wartung) |
| `MCP_TOKEN` | optional | ≥ 32 Zeichen zufällig. Aktiviert den MCP-Server unter `/mcp` (siehe unten). Leer = aus. |

## Lokale Entwicklung

```bash
npm install && npm --prefix web install
export DATABASE_URL=postgres://… APP_SECRET=… ADMIN_EMAIL=… ADMIN_INITIAL_PASSWORD=…
npm run dev                  # API auf :3000 (PORT)
npm --prefix web run dev     # Frontend auf :5173 (Proxy auf :3100 – in vite.config.js anpassen)
npm test                     # Unit-Tests; mit TEST_DATABASE_URL zusätzlich Budget-Integrationstest
```

Für Crawler-Tests gegen lokale Seiten: `CRAWLER_TEST_ALLOW_HOSTS=localhost:8088,localhost` (wird in Produktion ignoriert) und `node server/test/fixture-server.js`.

## Funktionen

**SEO**: Crawler (robots.txt, Sitemaps inkl. Index/WordPress-Sitemaps, BFS über interne Links, Limit je Website), technischer Audit & Onpage-Analyse (Status, Weiterleitungsketten, Title/Description, Überschriften, Canonical, Indexierung, strukturierte Daten, interne/externe Links, defekte Links, Bilder ohne Alt, Duplicate/Near-Duplicate Content, verwaiste & tiefe Seiten), Keyword-Kannibalisierung, Keyword-Recherche (Labs Ranked Keywords), Suchvolumen (Keywords Data, Standard-Queue), Ranking-Tracking (SERP Standard-Queue, wöchentlich, Top 20), Rankinghistorie, Wettbewerber (Labs + Positionsvergleich aus gespeicherten SERPs), Keyword-Gap (Labs Domain Intersection), eigener **IH-Sichtbarkeitswert** (kein Sistrix-Index), priorisierte Aufgaben mit URL, Element, Zustand, Problem, Keyword, Empfehlung, Begründung, Priorität, Status.

**GEO**: GEO-Audit mit nachvollziehbarem heuristischem Score (21 Kriterien in 6 Bereichen), Seiten-Scores, KI-Crawler-Zugriff, Prompts pro Projekt, regelbasierte Prompt-Vorschläge, Provider-Architektur (ChatGPT, Gemini, Perplexity = *API-Antwort/simuliert*; Google AI Overviews = *beobachtet*; Copilot = *nur manuell*), manuelle Erfassung echter Beobachtungen, Speicherung der Originalantworten, Erwähnungen, zitierte Quellen mit vollständigen URLs und Textabschnitt, Wettbewerber-Monitoring, Content-Gaps, Verlauf. **Kostenpflichtiges GEO-Monitoring ist standardmäßig gesperrt** und erfordert Freigabe + separates GEO-Budget.

**Kostenkontrolle**: Reservierung vor jeder kostenpflichtigen Abfrage (inkl. offener, noch nicht abgerechneter Aufgaben), Abrechnung mit dem von DataForSEO gemeldeten Betrag, Verbrauch je Projekt/Funktion/Monat, Vorab-Schätzung, Warnungen bei 50/80/100 %, Sperre bei 100 %, Caching (Labs 7 Tage, Suchvolumen 30 Tage inkl. projektübergreifender Wiederverwendung), Testmodus mit gekennzeichneten Testdaten.

**Sicherheit**: Admin-Login (scrypt), serverseitige Sessions (HttpOnly, Secure, SameSite=Strict, gleitend), Login-Rate-Limit + Sperre nach Fehlversuchen, globales Rate-Limit, CSRF-Header, Zod-Eingabevalidierung, Helmet/CSP/HSTS, SSRF-Schutz (nur http/https, Ports 80/443, DNS-Prüfung in der Verbindung selbst gegen Rebinding, jede Weiterleitung geprüft, private/reservierte IPv4/IPv6-Bereiche gesperrt), AES-256-GCM für gespeicherte API-Zugangsdaten, Fehlerprotokoll in DB + Container-Logs.

## MCP-Server (Claude & andere KI-Assistenten)

Mit gesetztem `MCP_TOKEN` stellt der Hub unter `POST /mcp` einen MCP-Server bereit (Streamable HTTP, zustandslos, JSON-RPC). Damit kann z. B. Claude den Hub direkt abfragen, ohne Browser.

- **Anmeldung**: `Authorization: Bearer <MCP_TOKEN>` (in Claude: eigener Connector mit Anmeldeart „API key“). Falls der Client keine Kopfzeile senden kann, funktioniert alternativ die geheime Adresse `/mcp/<MCP_TOKEN>` – dann steht der Token in der URL und damit ggf. in Proxy-Logs; die Kopfzeile ist vorzuziehen.
- **Lesend**: `list_sites`, `get_site_overview`, `get_keywords`, `get_pages`, `get_tasks`, `get_geo`, `get_costs`.
- **Schreibend, kostenlos**: `set_keyword_target_url`, `add_keywords`, `update_task`, `add_geo_prompts`, `start_crawl`.
- **Kostenpflichtig (DataForSEO)**: `start_rank_check`, `fetch_search_volume`, `run_geo_prompt` – liefern ohne `confirm=true` nur die Kostenschätzung und laufen immer über die Budgetkontrolle; `run_geo_prompt` nur bei freigegebenem GEO-Monitoring.
- Der Token gibt vollen Zugriff auf diese Werkzeuge. Zum Sperren `MCP_TOKEN` ändern oder entfernen und neu deployen.

## Offene / eingeschränkte Funktionen

- Google Search Console: Property pro Website speicherbar, OAuth-Abruf noch nicht implementiert.
- Microsoft Copilot: keine API – nur manuelle Erfassung.
- ChatGPT/Gemini/Perplexity über DataForSEO AI Optimization sind API-Antworten (simuliert, nicht die Plattform-Oberfläche). Parser ist generisch; nach der ersten echten Abfrage prüfen.
- Kein Core-Web-Vitals-/Lighthouse-Messwert (nur Antwortzeit des Crawlers).
- Crawler rendert kein JavaScript (wie viele KI-Crawler).
- WordPress-Plugin: WPML/Polylang-Zuordnung, Elementor-/Bricks-Templates, ACF-Options-Seiten, Taxonomie-Archive noch nicht; Oxygen 6 nur teilweise.
- Ein Benutzer (Administrator) – bewusst keine Mehrbenutzer-/SaaS-Funktionen.

Siehe `docs/DEPLOYMENT.md` für Deployment, Backups und Wiederherstellung.
