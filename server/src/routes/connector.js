// Schnittstelle für das WordPress-Plugin „Intelligence Hub Connector“.
// Authentifizierung per individuellem, widerrufbarem Verbindungsschlüssel (nur SHA-256-Hash gespeichert).
// Das Plugin überträgt ausschließlich Inhalts-Metadaten (lesend) – keine Passwörter, Benutzerlisten oder Plugin-Einstellungen.
import { z } from 'zod';
import { q, one, many } from '../lib/db.js';
import { sha256 } from '../lib/security.js';
import { bareHost } from '../services/crawler.js';
import { logInfo } from '../lib/log.js';

async function siteFromKey(req, reply) {
  const h = String(req.headers.authorization || '');
  const m = h.match(/^Bearer\s+(ihc_[A-Za-z0-9_-]{20,100})$/);
  if (!m) { reply.code(401).send({ error: 'Verbindungsschlüssel fehlt oder ist ungültig' }); return null; }
  const site = await one('SELECT * FROM sites WHERE wp_key_hash=$1', [sha256(m[1])]);
  if (!site) { reply.code(401).send({ error: 'Verbindungsschlüssel unbekannt oder widerrufen' }); return null; }
  await q('UPDATE sites SET wp_last_seen=now() WHERE id=$1', [site.id]);
  return site;
}

// Erlaubt: Host der Website im Hub + ausdrücklich hinterlegte zusätzliche WordPress-Adressen
function allowedHosts(site) {
  return [bareHost(new URL(site.url).hostname), ...(site.wp_allowed_hosts || []).map(h => bareHost(h))];
}
function hostMatches(site, siteUrl) {
  try { return allowedHosts(site).includes(bareHost(new URL(siteUrl).hostname)); } catch { return false; }
}
// Pfadvergleich, damit Aufgaben auch bei abweichender WordPress-Domain der richtigen Seite zugeordnet werden
export const PATH_SQL = col => `rtrim(regexp_replace(${col}, '^https?://[^/]+', ''), '/')`;

const SeoSchema = z.object({
  plugin: z.string().max(40).nullable().optional(),
  title: z.string().max(1000).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  focus_keyword: z.string().max(500).nullable().optional(),
  canonical: z.string().max(2000).nullable().optional(),
  noindex: z.boolean().nullable().optional()
}).partial();

const ItemSchema = z.object({
  id: z.number().int().positive(),
  type: z.string().max(60),
  status: z.string().max(30).optional(),
  url: z.string().max(2000),
  title: z.string().max(1000).optional().default(''),
  author: z.string().max(200).nullable().optional(),
  modified_gmt: z.string().max(40).nullable().optional(),
  builder: z.string().max(40).nullable().optional(),
  seo: SeoSchema.nullable().optional(),
  acf_fields: z.number().int().nonnegative().nullable().optional(),
  word_count: z.number().int().nonnegative().nullable().optional(),
  content_hash: z.string().max(80).nullable().optional(),
  edit_url: z.string().max(2000).nullable().optional(),
  builder_edit_url: z.string().max(2000).nullable().optional()
});

export default async function connectorRoutes(app) {
  const rl = { rateLimit: { max: 120, timeWindow: '1 minute', keyGenerator: req => String(req.headers.authorization || req.ip).slice(-24) } };

  app.post('/api/connector/v1/test', { config: rl }, async (req, reply) => {
    const site = await siteFromKey(req, reply); if (!site) return;
    const b = z.object({ site_url: z.string().url().max(500) }).partial().parse(req.body || {});
    return { ok: true, site: site.name, url: site.url, allowed_hosts: allowedHosts(site), detected: b.site_url || null, host_match: b.site_url ? hostMatches(site, b.site_url) : null, server_time: new Date().toISOString() };
  });

  app.post('/api/connector/v1/connect', { config: rl }, async (req, reply) => {
    const site = await siteFromKey(req, reply); if (!site) return;
    const b = z.object({
      site_url: z.string().url().max(500), wp_version: z.string().max(20), php_version: z.string().max(20).optional(),
      plugin_version: z.string().max(20), integrations: z.record(z.string(), z.union([z.boolean(), z.string().max(40)])).optional(),
      post_types: z.array(z.string().max(60)).max(100).optional()
    }).parse(req.body);
    if (!hostMatches(site, b.site_url)) return reply.code(400).send({ error: `Die WordPress-Adresse (${b.site_url}) passt nicht zur im Hub hinterlegten Website (${site.url}). Im Hub unter „Kunden & Websites“ → Website bearbeiten → „Zusätzliche WordPress-Adressen“ ergänzen.` });
    await q(`UPDATE sites SET wp_connected_at=COALESCE(wp_connected_at, now()), wp_info=$2, wp_sync_requested=true WHERE id=$1`, [site.id, JSON.stringify({ ...b, connected_at: new Date().toISOString() })]);
    await logInfo(`WordPress verbunden: ${site.name}`, { site: site.id, plugin: b.plugin_version });
    return { ok: true, site: site.name };
  });

  app.post('/api/connector/v1/sync', { config: rl, bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
    const site = await siteFromKey(req, reply); if (!site) return;
    if (!site.wp_connected_at) return reply.code(409).send({ error: 'Bitte zuerst „Verbindung herstellen“ ausführen' });
    const b = z.object({ items: z.array(ItemSchema).max(200), final: z.boolean().optional(), sync_started: z.string().max(40).optional(), all_ids: z.array(z.number().int()).max(100000).optional() }).parse(req.body);
    let changed = 0, inserted = 0;
    for (const it of b.items) {
      if (!hostMatches(site, it.url)) continue; // fremde URLs ignorieren
      const prev = await one('SELECT content_hash FROM wp_content WHERE site_id=$1 AND wp_id=$2', [site.id, it.id]);
      const isChanged = prev && prev.content_hash !== it.content_hash;
      if (!prev) inserted++; else if (isChanged) changed++;
      await q(`INSERT INTO wp_content(site_id, wp_id, post_type, status, url, title, author, modified_gmt, builder, seo_plugin, seo, acf_fields, word_count, content_hash, edit_url, builder_edit_url, changed_at, synced_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now(), now())
        ON CONFLICT (site_id, wp_id) DO UPDATE SET post_type=EXCLUDED.post_type, status=EXCLUDED.status, url=EXCLUDED.url, title=EXCLUDED.title, author=EXCLUDED.author,
          modified_gmt=EXCLUDED.modified_gmt, builder=EXCLUDED.builder, seo_plugin=EXCLUDED.seo_plugin, seo=EXCLUDED.seo, acf_fields=EXCLUDED.acf_fields, word_count=EXCLUDED.word_count,
          edit_url=EXCLUDED.edit_url, builder_edit_url=EXCLUDED.builder_edit_url, synced_at=now(),
          changed_at=CASE WHEN wp_content.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN now() ELSE wp_content.changed_at END,
          content_hash=EXCLUDED.content_hash`,
      [site.id, it.id, it.type, it.status || null, it.url, it.title, it.author || null, it.modified_gmt ? new Date(it.modified_gmt + (it.modified_gmt.endsWith('Z') ? '' : 'Z')) : null,
        it.builder || null, it.seo?.plugin || null, it.seo ? JSON.stringify(it.seo) : null, it.acf_fields ?? null, it.word_count ?? null, it.content_hash || null, it.edit_url || null, it.builder_edit_url || null]);
    }
    let removed = 0;
    if (b.final) {
      if (b.all_ids) removed = (await q('DELETE FROM wp_content WHERE site_id=$1 AND NOT (wp_id = ANY($2::bigint[]))', [site.id, b.all_ids])).rowCount;
      await q('UPDATE sites SET wp_last_sync=now(), wp_sync_requested=false WHERE id=$1', [site.id]);
    }
    return { ok: true, received: b.items.length, inserted, changed, removed };
  });

  app.get('/api/connector/v1/poll', { config: rl }, async (req, reply) => {
    const site = await siteFromKey(req, reply); if (!site) return;
    return { sync_requested: site.wp_sync_requested, last_sync: site.wp_last_sync };
  });

  app.get('/api/connector/v1/tasks', { config: rl }, async (req, reply) => {
    const site = await siteFromKey(req, reply); if (!site) return;
    const rows = await many(`SELECT t.id, t.module, t.url, t.element, t.problem, t.recommendation, t.priority, t.status, t.keyword, w.wp_id
      FROM tasks t LEFT JOIN wp_content w ON w.site_id=t.site_id AND ${PATH_SQL('w.url')}=${PATH_SQL('t.url')}
      WHERE t.site_id=$1 AND t.status IN ('open','in_progress') ORDER BY t.impact_score DESC LIMIT 300`, [site.id]);
    return { site: site.name, hub_url: null, tasks: rows };
  });

  app.post('/api/connector/v1/disconnect', { config: rl }, async (req, reply) => {
    const site = await siteFromKey(req, reply); if (!site) return;
    await q('UPDATE sites SET wp_connected_at=NULL, wp_info=NULL WHERE id=$1', [site.id]);
    await logInfo(`WordPress-Verbindung vom Plugin getrennt: ${site.name}`);
    return { ok: true };
  });
}
