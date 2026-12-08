# Deployment, Backups & Wiederherstellung

## Coolify-Konfiguration

| Ressource | Name | UUID |
|---|---|---|
| Projekt | Intelligence Hub | `e9apworqqozlqvlknkilxffe` (Environment `production`) |
| Datenbank | postgresql-intelligence-hub (postgres:16-alpine, Limit 512 MB) | `zye7uncxa1atftstnsgobixp` |
| Anwendung | intelligence-hub (Dockerfile, Port 3000, Limit 768 MB) | `yf1muum0tu7ucvarguupqrzk` |
| Server | localhost (Hetzner, Traefik, Let's Encrypt) | `yylj90lmskezqcwe37de5ldj` |

- **Domain**: `https://intellect-hub.ad-d.info` – HTTPS über Traefik/Let's Encrypt (DNS-A-Record → 167.233.142.76).
- **Build**: `Dockerfile` (Multi-Stage: Frontend-Build → Plugin-ZIP → schlanke Node-22-Alpine-Runtime als Benutzer `node`).
- **Auto-Deploy**: GitHub-App mit Zugriff auf `aleksejdom/intelligence-hub`; jeder Push auf `main` löst ein Deployment aus.
- **Healthcheck**: `GET /health` (prüft DB-Verbindung), Intervall 10 s; Docker-HEALTHCHECK im Image zusätzlich.
- **Neustart**: Coolify-Standard `unless-stopped`; Container fährt bei SIGTERM sauber herunter (laufende Jobs bis 20 s abwarten).
- **Migrationen**: laufen beim Start automatisch (Advisory-Lock, idempotent).
- **Persistenz**: Alle Daten liegen in PostgreSQL (Coolify-Volume der DB-Ressource). Der App-Container ist zustandslos – Redeployments verlieren keine Daten.
- **Redis**: bewusst nicht eingesetzt. Job-Queue, Cache und Sessions laufen in PostgreSQL; spart RAM auf dem gemeinsam genutzten Server.

### Umgebungsvariablen der Anwendung (in Coolify, nicht im Repo)

```
NODE_ENV=production
PORT=3000
DATABASE_URL=postgres://ihub:<DB-Passwort>@zye7uncxa1atftstnsgobixp:5432/intelligence_hub
APP_SECRET=<zufällig, ≥ 32 Zeichen – niemals ändern>
ADMIN_EMAIL=<Login-E-Mail>
ADMIN_INITIAL_PASSWORD=<nur für ersten Start; danach in der App ändern>
PUBLIC_URL=https://intellect-hub.ad-d.info
MONTHLY_BUDGET_USD=10
# optional:
DATAFORSEO_LOGIN=
DATAFORSEO_PASSWORD=
```

## Live-Tests im Container

In Coolify (Anwendung → *Scheduled Tasks*, deaktiviert, nur manuell ausführen):

- `smoketest` – `node server/src/cli/smoke.js full`: 30 End-to-End-Prüfungen (Login, CSRF, SSRF, Crawler, SEO/GEO-Audit, DataForSEO im Testmodus, Budget, WordPress-Connector, Plugin-Download). Legt Kunde „Smoketest“ an.
- `persist-check` – prüft nach einem Redeployment, ob die Testdaten noch vorhanden sind.
- `smoketest-cleanup` – entfernt die Testdaten wieder.
- `inspect` – zeigt die letzten Crawls/Seiten (Diagnose).

Hinweis: Die Smoketests melden sich mit `ADMIN_EMAIL`/`ADMIN_INITIAL_PASSWORD` an. Nach einer Passwortänderung `SMOKE_EMAIL`/`SMOKE_PASSWORD` setzen.

## Backups

- Coolify-Backup-Zeitplan der Datenbank: **täglich 02:17 UTC**, `pg_dump` der Datenbank `intelligence_hub`, lokal 14 Sicherungen / max. 30 Tage.
- Empfehlung: in Coolify zusätzlich ein S3-Ziel hinterlegen (z. B. Hetzner Object Storage oder der vorhandene MinIO-Dienst) und `save_s3` aktivieren, damit Backups auch einen Serverausfall überstehen.
- Manuelles Backup: Coolify → Datenbank → *Backups* → *Backup now*.

## Wiederherstellung

1. Coolify → Projekt *Intelligence Hub* → Datenbank → *Backups* → gewünschte Sicherung herunterladen (`.dmp`, Custom-Format).
2. Anwendung stoppen (verhindert Schreibzugriffe).
3. Wiederherstellen, z. B. über das Coolify-Terminal der Datenbank:
   ```bash
   pg_restore --clean --if-exists -U ihub -d intelligence_hub /pfad/zur/sicherung.dmp
   ```
   oder in Coolify über *Import Backup* der Datenbank-Ressource.
4. Anwendung starten – Migrationen prüfen den Schema-Stand automatisch.
5. Wichtig: Es muss dasselbe `APP_SECRET` verwendet werden, sonst sind die verschlüsselt gespeicherten DataForSEO-Zugangsdaten unlesbar (dann einfach neu eingeben).

## Rollback

Coolify → Anwendung → *Deployments* → älteres Image *Rollback*. Migrationen sind additiv; ein Rollback der App ist ohne DB-Änderung möglich, solange keine neuen Spalten zwingend benötigt werden.

## Laufende Kosten (Schätzung)

| Posten | Kosten |
|---|---|
| Server | bestehender Hetzner-Server – keine Zusatzkosten (≈ 150–250 MB RAM für App + DB im Leerlauf) |
| DataForSEO Ranking-Tracking | ≈ 0,0012 USD je Keyword & Woche (Top 20, Standard-Queue) → 100 Keywords ≈ 0,52 USD/Monat |
| Keyword-Recherche / Wettbewerber / Gap (Labs) | ≈ 0,02 USD je Abfrage à 100 Datensätze, 7 Tage gecacht |
| Suchvolumen | ≈ 0,05 USD je Abfrage (bis 1.000 Keywords), 30 Tage gecacht |
| GEO-Monitoring (optional) | ≈ 0,02 USD je LLM-Antwort, ≈ 0,0012 USD je AI-Overview-Abfrage – nur nach Freigabe mit separatem Budget |
| Internes Limit | 10 USD/Monat (SEO), GEO 0 USD bis zur Freigabe |

DataForSEO setzt ein Mindestguthaben (Aufladung) voraus; abgerechnet wird nur der tatsächliche Verbrauch.
