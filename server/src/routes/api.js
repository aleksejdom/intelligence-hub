import { z } from 'zod';
import { q, one, many } from '../lib/db.js';
import { sessionUser } from './auth.js';
import { sha256, randomToken } from '../lib/security.js';
import { assertSafeUrl } from '../lib/safeFetch.js';
import { bareHost } from '../services/crawler.js';
import { PATH_SQL } from './connector.js';
import { enqueue } from '../jobs/queue.js';
import * as budget from '../services/budget.js';
import * as dfs from '../services/dataforseo.js';
import * as kw from '../services/keywords.js';
import * as rk from '../services/rankings.js';
import * as geo from '../services/geo.js';
import { providerStatus, PROVIDERS } from '../services/geoProviders.js';
import { allPublicSettings, setSetting, deleteSetting, getDfsCredentials, getSetting } from '../services/settings.js';

const uuid = z.string().uuid();
const notFound = msg => Object.assign(new Error(msg || 'Nicht gefunden'), { status: 404 });
const bad = msg => Object.assign(new Error(msg), { status: 400 });

async function getSite(id) {
  const s = await one('SELECT * FROM sites WHERE id=$1', [uuid.parse(id)]);
  if (!s) throw notFound('Website nicht gefunden');
  return s;
}

function publicSite(s) {
  const { wp_key_hash, ...rest } = s;
  return { ...rest, wp_key_set: !!wp_key_hash };
}

const SiteInput = z.object({
  client_id: uuid,
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().max(500),
  brand_terms: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  language_code: z.string().regex(/^[a-z]{2}$/).optional(),
  location_code: z.number().int().positive().optional(),
  location_name: z.string().max(200).optional(),
  device: z.enum(['desktop', 'mobile']).optional(),
  rank_depth: z.number().int().min(10).max(100).optional(),
  rank_frequency: z.enum(['weekly', 'off']).optional(),
  crawl_limit: z.number().int().min(1).max(5000).optional(),
  respect_robots: z.boolean().optional(),
  gsc_property: z.string().max(300).nullable().optional(),
  wp_allowed_hosts: z.array(z.string().trim().min(3).max(200)).max(10).optional()
});

function cleanSiteUrl(raw) {
  let u = raw.trim();
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  const parsed = assertSafeUrl(u);
  return parsed.origin + (parsed.pathname === '/' ? '/' : parsed.pathname);
}

function cleanHosts(list) {
  return [...new Set(list.map(h => { const v = h.replace(/^https?:\/\//i, '').split('/')[0].toLowerCase(); if (!/^[a-z0-9.-]+(:\d+)?$/.test(v) || !v.includes('.')) throw bad(`Ungültige Adresse: ${h}`); return bareHost(v); }))];
}

const csvEscape = v => { const s = v == null ? '' : String(v); return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

export default async function apiRoutes(app) {
  // Alle /api-Routen außer Auth & Connector benötigen eine gültige Sitzung + CSRF-Header für schreibende Anfragen
  app.addHook('preHandler', async (req, reply) => {
    if (!req.url.startsWith('/api/') || req.url.startsWith('/api/auth/') || req.url.startsWith('/api/connector/')) return;
    const user = await sessionUser(req);
    if (!user) return reply.code(401).send({ error: 'Sitzung abgelaufen – bitte erneut anmelden' });
    if (req.method !== 'GET' && req.headers['x-ih-csrf'] !== '1') return reply.code(403).send({ error: 'CSRF-Prüfung fehlgeschlagen' });
    req.user = user;
  });

  // ---------------- Übersicht & Suche ----------------
  app.get('/api/overview', async () => {
    const sites = await many(`SELECT s.id, s.name, s.url, s.client_id, c.name AS client_name, s.wp_connected_at, s.wp_last_sync,
        (SELECT row_to_json(x) FROM (SELECT id, status, finished_at, pages_crawled FROM crawls WHERE site_id=s.id ORDER BY created_at DESC LIMIT 1) x) AS last_crawl,
        (SELECT score FROM geo_audits WHERE site_id=s.id ORDER BY created_at DESC LIMIT 1) AS geo_score,
        (SELECT COUNT(*)::int FROM tasks WHERE site_id=s.id AND module='seo' AND status IN ('open','in_progress')) AS seo_open,
        (SELECT COUNT(*)::int FROM tasks WHERE site_id=s.id AND module='geo' AND status IN ('open','in_progress')) AS geo_open,
        (SELECT COUNT(*)::int FROM tasks WHERE site_id=s.id AND priority='high' AND status IN ('open','in_progress')) AS high_open,
        (SELECT COUNT(*)::int FROM keywords WHERE site_id=s.id AND tracked) AS keywords,
        (SELECT row_to_json(v) FROM (SELECT value, day, is_test, top10 FROM visibility_snapshots WHERE site_id=s.id ORDER BY day DESC LIMIT 1) v) AS visibility
      FROM sites s JOIN clients c ON c.id=s.client_id ORDER BY c.name, s.name`);
    const counts = await one(`SELECT (SELECT COUNT(*)::int FROM clients) clients, (SELECT COUNT(*)::int FROM sites) sites,
      (SELECT COUNT(*)::int FROM tasks WHERE status IN ('open','in_progress')) open_tasks, (SELECT COUNT(*)::int FROM keywords WHERE tracked) keywords,
      (SELECT COUNT(*)::int FROM jobs WHERE status IN ('queued','running')) jobs`);
    return { counts, sites, budget: { seo: await budget.status('seo'), geo: await budget.status('geo') }, dfsMode: await dfs.mode() };
  });

  app.get('/api/search', async req => {
    const term = String(req.query.q || '').trim().slice(0, 100);
    if (term.length < 2) return { results: [] };
    const like = `%${term}%`;
    const [clients, sites, pages, keywords, tasks] = await Promise.all([
      many(`SELECT id, name FROM clients WHERE name ILIKE $1 LIMIT 5`, [like]),
      many(`SELECT id, name, url, client_id FROM sites WHERE name ILIKE $1 OR url ILIKE $1 LIMIT 5`, [like]),
      many(`SELECT DISTINCT ON (p.url) p.id, p.url, p.title, p.site_id FROM pages p JOIN (SELECT DISTINCT ON (site_id) id FROM crawls WHERE status='complete' ORDER BY site_id, finished_at DESC) lc ON lc.id=p.crawl_id
        WHERE p.url ILIKE $1 OR p.title ILIKE $1 LIMIT 8`, [like]),
      many(`SELECT id, keyword, site_id FROM keywords WHERE keyword ILIKE $1 LIMIT 8`, [like]),
      many(`SELECT id, problem, url, site_id, module FROM tasks WHERE (problem ILIKE $1 OR url ILIKE $1 OR keyword ILIKE $1) AND status IN ('open','in_progress') LIMIT 8`, [like])
    ]);
    return { results: [
      ...clients.map(x => ({ type: 'client', id: x.id, label: x.name })),
      ...sites.map(x => ({ type: 'site', id: x.id, label: x.name, sub: x.url, site_id: x.id })),
      ...pages.map(x => ({ type: 'page', id: x.id, label: x.title || x.url, sub: x.url, site_id: x.site_id })),
      ...keywords.map(x => ({ type: 'keyword', id: x.id, label: x.keyword, site_id: x.site_id })),
      ...tasks.map(x => ({ type: 'task', id: x.id, label: x.problem, sub: x.url, site_id: x.site_id, module: x.module }))
    ] };
  });

  // ---------------- Kunden & Websites ----------------
  app.get('/api/clients', async () => {
    const clients = await many('SELECT * FROM clients ORDER BY name');
    const sites = await many('SELECT * FROM sites ORDER BY name');
    return clients.map(c => ({ ...c, sites: sites.filter(s => s.client_id === c.id).map(publicSite) }));
  });
  app.post('/api/clients', async req => {
    const b = z.object({ name: z.string().trim().min(1).max(120), notes: z.string().max(2000).optional() }).parse(req.body);
    return one('INSERT INTO clients(name, notes) VALUES ($1,$2) RETURNING *', [b.name, b.notes || null]);
  });
  app.patch('/api/clients/:id', async req => {
    const b = z.object({ name: z.string().trim().min(1).max(120).optional(), notes: z.string().max(2000).nullable().optional() }).parse(req.body);
    const r = await one('UPDATE clients SET name=COALESCE($2,name), notes=COALESCE($3,notes) WHERE id=$1 RETURNING *', [uuid.parse(req.params.id), b.name, b.notes]);
    if (!r) throw notFound();
    return r;
  });
  app.delete('/api/clients/:id', async req => {
    const r = await q('DELETE FROM clients WHERE id=$1', [uuid.parse(req.params.id)]);
    return { deleted: r.rowCount };
  });

  app.post('/api/sites', async req => {
    const b = SiteInput.parse(req.body);
    const url = cleanSiteUrl(b.url);
    if (!(await one('SELECT 1 FROM clients WHERE id=$1', [b.client_id]))) throw notFound('Kunde nicht gefunden');
    const d = await allPublicSettings();
    const s = await one(`INSERT INTO sites(client_id, name, url, host, brand_terms, language_code, location_code, location_name, device, rank_depth, rank_frequency, crawl_limit, respect_robots)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [b.client_id, b.name, url, bareHost(new URL(url).hostname), b.brand_terms || [b.name], b.language_code || d.default_language_code, b.location_code || d.default_location_code,
      b.location_name || d.default_location_name, b.device || d.default_device, b.rank_depth || d.rank_default_depth, b.rank_frequency || 'weekly', b.crawl_limit || 500, b.respect_robots ?? true]);
    return publicSite(s);
  });
  app.get('/api/sites/:id', async req => {
    const s = await getSite(req.params.id);
    const client = await one('SELECT * FROM clients WHERE id=$1', [s.client_id]);
    const lastCrawl = await one('SELECT id, status, started_at, finished_at, pages_crawled, pages_found, error, stats - \'linkedFrom\' AS stats, sitemaps FROM crawls WHERE site_id=$1 ORDER BY created_at DESC LIMIT 1', [s.id]);
    return { ...publicSite(s), client, lastCrawl };
  });
  app.patch('/api/sites/:id', async req => {
    const s = await getSite(req.params.id);
    const b = SiteInput.partial().parse(req.body);
    const url = b.url ? cleanSiteUrl(b.url) : s.url;
    const r = await one(`UPDATE sites SET client_id=$2, name=$3, url=$4, host=$5, brand_terms=$6, language_code=$7, location_code=$8, location_name=$9, device=$10,
      rank_depth=$11, rank_frequency=$12, crawl_limit=$13, respect_robots=$14, gsc_property=$15, wp_allowed_hosts=$16 WHERE id=$1 RETURNING *`,
    [s.id, b.client_id || s.client_id, b.name || s.name, url, bareHost(new URL(url).hostname), b.brand_terms || s.brand_terms, b.language_code || s.language_code, b.location_code || s.location_code,
      b.location_name || s.location_name, b.device || s.device, b.rank_depth || s.rank_depth, b.rank_frequency || s.rank_frequency, b.crawl_limit || s.crawl_limit, b.respect_robots ?? s.respect_robots,
      b.gsc_property !== undefined ? b.gsc_property : s.gsc_property,
      b.wp_allowed_hosts ? cleanHosts(b.wp_allowed_hosts) : s.wp_allowed_hosts]);
    return publicSite(r);
  });
  app.delete('/api/sites/:id', async req => {
    const r = await q('DELETE FROM sites WHERE id=$1', [uuid.parse(req.params.id)]);
    return { deleted: r.rowCount };
  });

  // WordPress-Verbindungsschlüssel
  app.post('/api/sites/:id/wp-key', async req => {
    const s = await getSite(req.params.id);
    const key = 'ihc_' + randomToken(32);
    await q('UPDATE sites SET wp_key_hash=$2, wp_key_prefix=$3, wp_key_created=now(), wp_connected_at=NULL WHERE id=$1', [s.id, sha256(key), key.slice(0, 10)]);
    return { key, note: 'Der Schlüssel wird nur einmal angezeigt. Im WordPress-Plugin unter Werkzeuge → Intelligence Hub eintragen.' };
  });
  app.delete('/api/sites/:id/wp-key', async req => {
    const s = await getSite(req.params.id);
    await q('UPDATE sites SET wp_key_hash=NULL, wp_key_prefix=NULL, wp_connected_at=NULL WHERE id=$1', [s.id]);
    return { revoked: true };
  });
  app.post('/api/sites/:id/wp-sync-request', async req => {
    const s = await getSite(req.params.id);
    await q('UPDATE sites SET wp_sync_requested=true WHERE id=$1', [s.id]);
    return { requested: true, note: 'Das Plugin synchronisiert beim nächsten Abruf (spätestens nach ca. 1 Stunde) oder sofort über „Jetzt synchronisieren“ in WordPress.' };
  });
  app.get('/api/wp/connections', async () => {
    const rows = await many(`SELECT s.id, s.name, s.url, s.wp_allowed_hosts, s.wp_key_prefix, s.wp_key_created, s.wp_connected_at, s.wp_last_seen, s.wp_last_sync, s.wp_info, s.wp_sync_requested, c.name AS client_name,
      (SELECT COUNT(*)::int FROM wp_content w WHERE w.site_id=s.id) AS items,
      (SELECT COUNT(*)::int FROM wp_content w WHERE w.site_id=s.id AND w.changed_at > now() - interval '7 days') AS changed_7d
      FROM sites s JOIN clients c ON c.id=s.client_id ORDER BY c.name, s.name`);
    return rows;
  });
  app.get('/api/sites/:id/wp/content', async req => {
    const s = await getSite(req.params.id);
    return many('SELECT * FROM wp_content WHERE site_id=$1 ORDER BY changed_at DESC NULLS LAST LIMIT 2000', [s.id]);
  });

  // ---------------- Crawls & Seiten ----------------
  app.post('/api/sites/:id/crawl', async req => {
    const s = await getSite(req.params.id);
    const running = await one(`SELECT id FROM crawls WHERE site_id=$1 AND status IN ('queued','running') AND created_at > now() - interval '2 hours'`, [s.id]);
    if (running) return { crawlId: running.id, alreadyRunning: true };
    const c = await one('INSERT INTO crawls(site_id) VALUES ($1) RETURNING id', [s.id]);
    await enqueue('crawl', { crawlId: c.id, siteId: s.id }, { maxAttempts: 1 });
    return { crawlId: c.id };
  });
  app.get('/api/sites/:id/crawls', async req => {
    const s = await getSite(req.params.id);
    return many(`SELECT id, status, created_at, started_at, finished_at, pages_crawled, pages_found, error, stats - 'linkedFrom' AS stats, sitemaps FROM crawls WHERE site_id=$1 ORDER BY created_at DESC LIMIT 30`, [s.id]);
  });
  app.get('/api/crawls/:id', async req => {
    const c = await one(`SELECT id, site_id, status, created_at, started_at, finished_at, pages_crawled, pages_found, error, stats - 'linkedFrom' AS stats, sitemaps, robots_txt FROM crawls WHERE id=$1`, [uuid.parse(req.params.id)]);
    if (!c) throw notFound();
    return c;
  });
  app.get('/api/sites/:id/pages', async req => {
    const s = await getSite(req.params.id);
    const crawl = await one(`SELECT id, finished_at FROM crawls WHERE site_id=$1 AND status='complete' ORDER BY finished_at DESC LIMIT 1`, [s.id]);
    if (!crawl) return { crawl: null, pages: [] };
    const pages = await many(`SELECT p.id, p.url, p.final_url, p.status_code, p.depth, p.in_sitemap, p.is_html, p.title, p.meta_description, p.h1, p.canonical, p.indexable, p.meta_robots,
        p.word_count, p.links_internal, p.links_external, p.images_total, jsonb_array_length(COALESCE(p.images_no_alt,'[]')) AS images_no_alt, p.schema_types, p.load_ms, p.robots_blocked, p.error,
        (SELECT COUNT(*)::int FROM tasks t WHERE t.site_id=p.site_id AND t.url=p.url AND t.status IN ('open','in_progress')) AS open_tasks
      FROM pages p WHERE p.crawl_id=$1 ORDER BY p.depth NULLS LAST, p.url`, [crawl.id]);
    return { crawl, pages };
  });
  app.get('/api/pages/:id', async req => {
    const p = await one('SELECT * FROM pages WHERE id=$1', [uuid.parse(req.params.id)]);
    if (!p) throw notFound();
    const tasks = await many(`SELECT * FROM tasks WHERE site_id=$1 AND url=$2 ORDER BY status='done', impact_score DESC`, [p.site_id, p.url]);
    const wp = await one(`SELECT * FROM wp_content WHERE site_id=$1 AND ${PATH_SQL('url')}=${PATH_SQL('$2::text')}`, [p.site_id, p.final_url || p.url]);
    const crawl = await one('SELECT stats FROM crawls WHERE id=$1', [p.crawl_id]);
    const keywords = await many(`SELECT id, keyword, last_position, search_volume FROM keywords WHERE site_id=$1 AND (rtrim(last_url,'/')=rtrim($2,'/') OR rtrim(target_url,'/')=rtrim($2,'/'))`, [p.site_id, p.url]);
    return { page: p, tasks, wp, keywords, linkedFrom: crawl?.stats?.linkedFrom?.[p.url] || [], geoScore: geo.pageScore(p) };
  });
  app.get('/api/sites/:id/seo/summary', async req => {
    const s = await getSite(req.params.id);
    const crawl = await one(`SELECT id, finished_at, pages_crawled, stats - 'linkedFrom' AS stats, sitemaps FROM crawls WHERE site_id=$1 AND status='complete' ORDER BY finished_at DESC LIMIT 1`, [s.id]);
    const issues = await many(`SELECT code, problem, priority, COUNT(*)::int AS n FROM tasks WHERE site_id=$1 AND module='seo' AND status IN ('open','in_progress') GROUP BY 1,2,3 ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, n DESC`, [s.id]);
    const pageStats = crawl ? await one(`SELECT COUNT(*)::int total, COUNT(*) FILTER (WHERE is_html)::int html, COUNT(*) FILTER (WHERE indexable)::int indexable,
        COUNT(*) FILTER (WHERE status_code >= 400 OR error IS NOT NULL)::int errors, COUNT(*) FILTER (WHERE status_code BETWEEN 300 AND 399 OR jsonb_array_length(COALESCE(redirect_chain,'[]'))>0)::int redirects,
        COUNT(*) FILTER (WHERE is_html AND NOT indexable)::int non_indexable, ROUND(AVG(word_count) FILTER (WHERE indexable))::int avg_words, ROUND(AVG(load_ms))::int avg_ms
      FROM pages WHERE crawl_id=$1`, [crawl.id]) : null;
    const health = pageStats && pageStats.html ? Math.max(0, Math.round(100 - (issues.reduce((sum, i) => sum + i.n * (i.priority === 'high' ? 3 : i.priority === 'medium' ? 1.5 : 0.5), 0) / pageStats.html) * 4)) : null;
    const vis = await many('SELECT day, value, keywords, top3, top10, top20, is_test FROM visibility_snapshots WHERE site_id=$1 ORDER BY day', [s.id]);
    return { crawl, issues, pageStats, health, visibility: vis, visibilityFormula: rk.VISIBILITY_FORMULA };
  });
  app.post('/api/sites/:id/seo/audit', async req => {
    const s = await getSite(req.params.id);
    const id = await enqueue('seo_audit', { siteId: s.id }, { dedupeKey: 'seo_audit:' + s.id });
    return { jobId: id };
  });

  // ---------------- Aufgaben ----------------
  app.get('/api/tasks', async req => {
    const f = z.object({ siteId: uuid.optional(), module: z.enum(['seo', 'geo']).optional(), status: z.string().max(40).optional(), url: z.string().max(2000).optional() }).parse(req.query);
    const where = [], params = [];
    if (f.siteId) { params.push(f.siteId); where.push(`t.site_id=$${params.length}`); }
    if (f.module) { params.push(f.module); where.push(`t.module=$${params.length}`); }
    if (f.status && f.status !== 'all') { params.push(f.status.split(',')); where.push(`t.status = ANY($${params.length})`); }
    if (f.url) { params.push(f.url); where.push(`t.url=$${params.length}`); }
    return many(`SELECT t.*, s.name AS site_name, c.name AS client_name,
        (SELECT edit_url FROM wp_content w WHERE w.site_id=t.site_id AND ${PATH_SQL('w.url')}=${PATH_SQL('t.url')} LIMIT 1) AS wp_edit_url,
        (SELECT builder_edit_url FROM wp_content w WHERE w.site_id=t.site_id AND ${PATH_SQL('w.url')}=${PATH_SQL('t.url')} LIMIT 1) AS wp_builder_edit_url
      FROM tasks t JOIN sites s ON s.id=t.site_id JOIN clients c ON c.id=s.client_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'open' THEN 1 ELSE 2 END, t.impact_score DESC, t.created_at LIMIT 5000`, params);
  });
  app.patch('/api/tasks/:id', async req => {
    const b = z.object({ status: z.enum(['open', 'in_progress', 'done', 'ignored']).optional(), note: z.string().max(2000).nullable().optional(), priority: z.enum(['high', 'medium', 'low']).optional() }).parse(req.body);
    const r = await one(`UPDATE tasks SET status=COALESCE($2,status), note=CASE WHEN $3::boolean THEN $4 ELSE note END, priority=COALESCE($5,priority), auto_resolved=false, updated_at=now() WHERE id=$1 RETURNING *`,
      [uuid.parse(req.params.id), b.status || null, b.note !== undefined, b.note ?? null, b.priority || null]);
    if (!r) throw notFound();
    return r;
  });
  app.get('/api/tasks/export.csv', async (req, reply) => {
    const siteId = uuid.parse(req.query.siteId);
    const rows = await many(`SELECT module, priority, status, url, element, current_state, problem, keyword, recommendation, reasoning, created_at FROM tasks WHERE site_id=$1 ORDER BY module, impact_score DESC`, [siteId]);
    const head = ['Modul', 'Priorität', 'Status', 'URL', 'Element', 'Aktueller Zustand', 'Problem', 'Keyword', 'Empfehlung', 'Begründung', 'Erstellt'];
    const csv = '﻿' + [head.join(';'), ...rows.map(r => Object.values(r).map(csvEscape).join(';'))].join('\n');
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="aufgaben-${siteId.slice(0, 8)}.csv"`);
    return csv;
  });

  // ---------------- Keywords & Rankings ----------------
  app.get('/api/sites/:id/keywords', async req => {
    const s = await getSite(req.params.id);
    return many(`SELECT k.*, (SELECT json_agg(x ORDER BY x.created_at) FROM (SELECT position, created_at, is_test FROM rank_checks rc WHERE rc.keyword_id=k.id AND rc.status='complete' ORDER BY created_at DESC LIMIT 12) x) AS history
      FROM keywords k WHERE k.site_id=$1 ORDER BY k.tracked DESC, k.search_volume DESC NULLS LAST, k.keyword`, [s.id]);
  });
  app.post('/api/sites/:id/keywords', async req => {
    const s = await getSite(req.params.id);
    const b = z.object({ keywords: z.array(z.string().trim().min(1).max(180)).min(1).max(500), tracked: z.boolean().optional(), tags: z.array(z.string().max(40)).max(10).optional() }).parse(req.body);
    let added = 0;
    for (const k of [...new Set(b.keywords.map(x => x.toLowerCase()))]) {
      const r = await q(`INSERT INTO keywords(site_id, keyword, tracked, tags) VALUES ($1,$2,$3,$4) ON CONFLICT (site_id, keyword) DO UPDATE SET tracked=keywords.tracked OR EXCLUDED.tracked`, [s.id, k, b.tracked ?? true, b.tags || []]);
      added += r.rowCount;
    }
    return { added };
  });
  app.patch('/api/keywords/:id', async req => {
    const b = z.object({ tracked: z.boolean().optional(), target_url: z.string().max(2000).nullable().optional(), tags: z.array(z.string().max(40)).max(10).optional() }).parse(req.body);
    const r = await one(`UPDATE keywords SET tracked=COALESCE($2,tracked), target_url=CASE WHEN $3::boolean THEN $4 ELSE target_url END, tags=COALESCE($5,tags) WHERE id=$1 RETURNING *`,
      [uuid.parse(req.params.id), b.tracked ?? null, b.target_url !== undefined, b.target_url ?? null, b.tags || null]);
    if (!r) throw notFound();
    return r;
  });
  app.post('/api/keywords/bulk', async req => {
    const b = z.object({ ids: z.array(uuid).min(1).max(2000), action: z.enum(['track', 'untrack', 'delete']) }).parse(req.body);
    const r = b.action === 'delete' ? await q('DELETE FROM keywords WHERE id = ANY($1)', [b.ids]) : await q('UPDATE keywords SET tracked=$2 WHERE id = ANY($1)', [b.ids, b.action === 'track']);
    return { affected: r.rowCount };
  });
  app.delete('/api/keywords/:id', async req => ({ deleted: (await q('DELETE FROM keywords WHERE id=$1', [uuid.parse(req.params.id)])).rowCount }));

  // Kostenschätzung vor umfangreichen Abfragen
  app.get('/api/sites/:id/estimate', async req => {
    const s = await getSite(req.params.id);
    const action = z.enum(['rank_check', 'keyword_research', 'search_volume', 'competitors', 'gap']).parse(req.query.action);
    const limit = Math.min(Number(req.query.limit) || 100, 1000);
    const tracked = (await one('SELECT COUNT(*)::int n FROM keywords WHERE site_id=$1 AND tracked', [s.id])).n;
    const vol = (await one(`SELECT COUNT(*)::int n FROM keywords WHERE site_id=$1 AND (search_volume IS NULL OR volume_updated < now() - interval '30 days')`, [s.id])).n;
    const est = { rank_check: dfs.estimate('serp', { depth: s.rank_depth, count: tracked }), keyword_research: dfs.estimate('labs', { limit }), search_volume: vol ? dfs.estimate('search_volume', { count: vol }) : 0, competitors: dfs.estimate('labs', { limit: 20 }), gap: dfs.estimate('labs', { limit }) }[action];
    const st = await budget.status('seo');
    const m = await dfs.mode();
    return { action, estimate: Math.round(est * 10000) / 10000, units: action === 'rank_check' ? tracked : action === 'search_volume' ? vol : limit, budget: st, mode: m, allowed: m === 'test' || (!st.blocked && st.used + est <= st.budget), monthlyProjection: action === 'rank_check' ? Math.round(est * 4.35 * 10000) / 10000 : null };
  });
  app.post('/api/sites/:id/keywords/research', async req => {
    const s = await getSite(req.params.id);
    const limit = z.number().int().min(10).max(1000).default(100).parse(req.body?.limit ?? 100);
    return kw.researchRankedKeywords(s.id, limit);
  });
  app.post('/api/sites/:id/keywords/volume', async req => kw.requestSearchVolume((await getSite(req.params.id)).id, { force: !!req.body?.force }));
  app.post('/api/sites/:id/rankings/check', async req => {
    const s = await getSite(req.params.id);
    const ids = req.body?.keywordIds ? z.array(uuid).parse(req.body.keywordIds) : null;
    const r = await rk.queueRankChecks(s.id, { keywordIds: ids });
    await enqueue('rank_collect', {}, { delaySec: (await dfs.mode()) === 'test' ? 1 : 120, dedupeKey: 'rank_collect' });
    return r;
  });
  app.post('/api/rankings/collect', async () => rk.collectRankChecks());
  app.get('/api/sites/:id/rankings', async req => {
    const s = await getSite(req.params.id);
    const history = await rk.rankHistory(s.id, req.query.keywordId ? uuid.parse(req.query.keywordId) : null);
    const pending = (await one(`SELECT COUNT(*)::int n FROM rank_checks WHERE site_id=$1 AND status='queued'`, [s.id])).n;
    const vis = await many('SELECT day, value, keywords, top3, top10, top20, is_test FROM visibility_snapshots WHERE site_id=$1 ORDER BY day', [s.id]);
    return { history, pending, visibility: vis, formula: rk.VISIBILITY_FORMULA };
  });
  app.get('/api/sites/:id/rankings/:keywordId/serp', async req => {
    const s = await getSite(req.params.id);
    return one(`SELECT serp, position, ranking_url, created_at, is_test FROM rank_checks WHERE site_id=$1 AND keyword_id=$2 AND status='complete' ORDER BY created_at DESC LIMIT 1`, [s.id, uuid.parse(req.params.keywordId)]);
  });

  // ---------------- Wettbewerber & Gaps ----------------
  app.get('/api/sites/:id/competitors', async req => many('SELECT * FROM competitors WHERE site_id=$1 ORDER BY source, domain', [(await getSite(req.params.id)).id]));
  app.post('/api/sites/:id/competitors', async req => {
    const s = await getSite(req.params.id);
    const d = z.string().trim().min(3).max(200).parse(req.body?.domain).replace(/^https?:\/\//, '').split('/')[0];
    return one(`INSERT INTO competitors(site_id, domain) VALUES ($1,$2) ON CONFLICT (site_id, domain) DO UPDATE SET domain=EXCLUDED.domain RETURNING *`, [s.id, bareHost(d)]);
  });
  app.delete('/api/competitors/:id', async req => ({ deleted: (await q('DELETE FROM competitors WHERE id=$1', [uuid.parse(req.params.id)])).rowCount }));
  app.post('/api/sites/:id/competitors/discover', async req => kw.findCompetitors((await getSite(req.params.id)).id));
  app.get('/api/sites/:id/competitors/matrix', async req => kw.competitorMatrix((await getSite(req.params.id)).id));
  app.post('/api/sites/:id/gap', async req => {
    const s = await getSite(req.params.id);
    const b = z.object({ domain: z.string().min(3).max(200), limit: z.number().int().min(10).max(1000).optional() }).parse(req.body);
    return kw.keywordGap(s.id, b.domain, b.limit || 100);
  });

  // ---------------- GEO ----------------
  app.get('/api/sites/:id/geo/audits', async req => many('SELECT id, score, pages, created_at, breakdown FROM geo_audits WHERE site_id=$1 ORDER BY created_at DESC LIMIT 30', [(await getSite(req.params.id)).id]));
  app.post('/api/sites/:id/geo/audit', async req => {
    const s = await getSite(req.params.id);
    return { jobId: await enqueue('geo_audit', { siteId: s.id }, { dedupeKey: 'geo_audit:' + s.id }) };
  });
  app.get('/api/sites/:id/geo/prompts', async req => {
    const s = await getSite(req.params.id);
    return many(`SELECT p.*, (SELECT COUNT(*)::int FROM geo_observations o WHERE o.prompt_id=p.id) AS observations,
      (SELECT row_to_json(x) FROM (SELECT provider, mode, brand_mentioned, site_cited, created_at FROM geo_observations o WHERE o.prompt_id=p.id ORDER BY created_at DESC LIMIT 1) x) AS last
      FROM geo_prompts p WHERE p.site_id=$1 ORDER BY p.created_at`, [s.id]);
  });
  app.post('/api/sites/:id/geo/prompts', async req => {
    const s = await getSite(req.params.id);
    const b = z.object({ prompts: z.array(z.object({ prompt: z.string().trim().min(3).max(500), topic: z.string().max(120).nullable().optional(), source: z.enum(['manual', 'suggested']).optional() })).min(1).max(100) }).parse(req.body);
    let added = 0;
    for (const p of b.prompts) added += (await q(`INSERT INTO geo_prompts(site_id, prompt, topic, source) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [s.id, p.prompt, p.topic || null, p.source || 'manual'])).rowCount;
    return { added };
  });
  app.patch('/api/geo/prompts/:id', async req => {
    const b = z.object({ active: z.boolean().optional(), topic: z.string().max(120).nullable().optional() }).parse(req.body);
    return one('UPDATE geo_prompts SET active=COALESCE($2,active), topic=COALESCE($3,topic) WHERE id=$1 RETURNING *', [uuid.parse(req.params.id), b.active ?? null, b.topic ?? null]);
  });
  app.delete('/api/geo/prompts/:id', async req => ({ deleted: (await q('DELETE FROM geo_prompts WHERE id=$1', [uuid.parse(req.params.id)])).rowCount }));
  app.get('/api/sites/:id/geo/prompt-suggestions', async req => geo.suggestPrompts((await getSite(req.params.id)).id));
  app.get('/api/geo/providers', async () => providerStatus());
  app.post('/api/geo/prompts/:id/run', async req => {
    const b = z.object({ provider: z.enum(Object.keys(PROVIDERS)) }).parse(req.body);
    // Vorab-Prüfung, damit die UI sofort eine verständliche Meldung erhält
    const st = (await providerStatus()).find(p => p.id === b.provider);
    if (!st.available) throw Object.assign(new Error(`${st.label}: ${st.reason}`), { status: 402 });
    const id = await enqueue('geo_run', { providerId: b.provider, promptId: uuid.parse(req.params.id) }, { maxAttempts: 1 });
    return { jobId: id, provider: st };
  });
  app.post('/api/geo/observations', async req => {
    const b = z.object({
      prompt_id: uuid, provider: z.enum(Object.keys(PROVIDERS)), answer: z.string().min(1).max(50000),
      citations: z.array(z.string().url().max(2000)).max(100).optional()
    }).parse(req.body);
    const p = await one('SELECT * FROM geo_prompts WHERE id=$1', [b.prompt_id]);
    if (!p) throw notFound('Prompt nicht gefunden');
    return geo.storeObservation({ siteId: p.site_id, promptId: p.id, provider: b.provider, mode: 'manual_import', answer: b.answer, citations: b.citations || [] });
  });
  app.get('/api/sites/:id/geo/observations', async req => {
    const s = await getSite(req.params.id);
    return many(`SELECT o.*, p.prompt FROM geo_observations o LEFT JOIN geo_prompts p ON p.id=o.prompt_id WHERE o.site_id=$1 ORDER BY o.created_at DESC LIMIT 500`, [s.id]);
  });
  app.delete('/api/geo/observations/:id', async req => ({ deleted: (await q('DELETE FROM geo_observations WHERE id=$1', [uuid.parse(req.params.id)])).rowCount }));
  app.get('/api/sites/:id/geo/mentions', async req => {
    const s = await getSite(req.params.id);
    return many(`SELECT m->>'name' AS name, m->>'type' AS type, COUNT(*)::int AS n, array_agg(DISTINCT o.provider) AS providers, array_agg(DISTINCT o.mode) AS modes, MAX(o.created_at) AS last_seen
      FROM geo_observations o, jsonb_array_elements(o.mentions) m WHERE o.site_id=$1 GROUP BY 1,2 ORDER BY n DESC`, [s.id]);
  });
  app.get('/api/sites/:id/geo/citations', async req => {
    const s = await getSite(req.params.id);
    return many(`SELECT c->>'url' AS url, c->>'domain' AS domain, COUNT(*)::int AS n, array_agg(DISTINCT o.provider) AS providers, array_agg(DISTINCT o.mode) AS modes,
        MAX(o.created_at) AS last_seen, (array_agg(c->>'segment') FILTER (WHERE c->>'segment' IS NOT NULL))[1] AS segment
      FROM geo_observations o, jsonb_array_elements(o.citations) c WHERE o.site_id=$1 GROUP BY 1,2 ORDER BY n DESC LIMIT 1000`, [s.id]);
  });
  app.get('/api/sites/:id/geo/content-gaps', async req => geo.contentGaps((await getSite(req.params.id)).id));
  app.get('/api/sites/:id/geo/visibility', async req => {
    const s = await getSite(req.params.id);
    const byProvider = await many(`SELECT provider, mode, COUNT(*)::int AS answers, COUNT(*) FILTER (WHERE brand_mentioned)::int AS mentioned, COUNT(*) FILTER (WHERE site_cited)::int AS cited
      FROM geo_observations WHERE site_id=$1 GROUP BY 1,2 ORDER BY 1,2`, [s.id]);
    const timeline = await many(`SELECT date_trunc('week', created_at)::date AS week, provider, mode, COUNT(*)::int AS answers, COUNT(*) FILTER (WHERE brand_mentioned)::int AS mentioned, COUNT(*) FILTER (WHERE site_cited)::int AS cited
      FROM geo_observations WHERE site_id=$1 GROUP BY 1,2,3 ORDER BY 1`, [s.id]);
    const audits = await many('SELECT score, created_at FROM geo_audits WHERE site_id=$1 ORDER BY created_at', [s.id]);
    return { byProvider, timeline, audits, providers: await providerStatus() };
  });

  // ---------------- Kosten ----------------
  app.get('/api/costs', async () => ({
    seo: await budget.status('seo'), geo: await budget.status('geo'), ...(await budget.breakdown()), mode: await dfs.mode(), pricing: dfs.PRICING,
    projection: await one(`SELECT COALESCE(SUM(n),0)::int AS tracked_keywords, COALESCE(SUM(n * s.rank_depth),0)::int AS serp_units FROM (SELECT site_id, COUNT(*) n FROM keywords WHERE tracked GROUP BY 1) k JOIN sites s ON s.id=k.site_id WHERE s.rank_frequency='weekly'`)
  }));

  // ---------------- Einstellungen ----------------
  app.get('/api/settings', async () => {
    const s = await allPublicSettings();
    const creds = await getDfsCredentials();
    return { ...s, dfs_configured: !!creds, dfs_source: creds?.source || null, dfs_login_hint: creds ? creds.login.replace(/(.{2}).*(@.*)?/, '$1•••$2') : null };
  });
  app.patch('/api/settings', async req => {
    const b = z.object({
      seo_budget_usd: z.number().min(0).max(10000).optional(), geo_budget_usd: z.number().min(0).max(10000).optional(), geo_paid_enabled: z.boolean().optional(),
      dfs_mode: z.enum(['live', 'sandbox', 'test']).optional(), rank_default_depth: z.number().int().min(10).max(100).optional(),
      rank_weekday: z.number().int().min(0).max(6).optional(), rank_hour_utc: z.number().int().min(0).max(23).optional(),
      default_language_code: z.string().regex(/^[a-z]{2}$/).optional(), default_location_code: z.number().int().optional(), default_location_name: z.string().max(200).optional(),
      default_device: z.enum(['desktop', 'mobile']).optional(), cache_days_volume: z.number().int().min(0).max(365).optional(), cache_days_labs: z.number().int().min(0).max(90).optional()
    }).parse(req.body);
    if (b.geo_paid_enabled === true && !(b.geo_budget_usd > 0) && !(Number(await getSetting('geo_budget_usd')) > 0)) throw bad('Für kostenpflichtiges GEO-Monitoring zuerst ein separates GEO-Budget > 0 festlegen.');
    for (const [k, v] of Object.entries(b)) await setSetting(k, v);
    return allPublicSettings();
  });
  app.put('/api/settings/dataforseo', async req => {
    const b = z.object({ login: z.string().trim().min(3).max(200), password: z.string().trim().min(6).max(200) }).parse(req.body);
    await setSetting('dfs_login', b.login, { secret: true });
    await setSetting('dfs_password', b.password, { secret: true });
    return { ok: true };
  });
  app.delete('/api/settings/dataforseo', async () => { await deleteSetting('dfs_login'); await deleteSetting('dfs_password'); return { ok: true }; });
  app.post('/api/settings/dataforseo/test', async () => {
    const m = await dfs.mode();
    if (m === 'test') return { ok: true, mode: m, note: 'Testmodus aktiv – keine echte Verbindung geprüft' };
    const data = await dfs.free('GET', 'appendix/user_data');
    const r = data.tasks?.[0]?.result?.[0];
    return { ok: true, mode: m, login: r?.login, balance: r?.money?.balance ?? null, currency: 'USD' };
  });
  app.get('/api/system/logs', async req => many(`SELECT * FROM app_log ${req.query.level ? 'WHERE level=$1' : ''} ORDER BY created_at DESC LIMIT 300`, req.query.level ? [String(req.query.level)] : []));
  app.get('/api/system/jobs', async () => many(`SELECT id, type, status, attempts, last_error, created_at, finished_at, run_at, payload FROM jobs ORDER BY created_at DESC LIMIT 200`));

  // ---------------- Berichte ----------------
  app.get('/api/sites/:id/report', async req => {
    const s = await getSite(req.params.id);
    const client = await one('SELECT name FROM clients WHERE id=$1', [s.client_id]);
    const crawl = await one(`SELECT finished_at, pages_crawled FROM crawls WHERE site_id=$1 AND status='complete' ORDER BY finished_at DESC LIMIT 1`, [s.id]);
    const tasks = await many(`SELECT module, priority, status, url, element, problem, keyword, recommendation FROM tasks WHERE site_id=$1 AND status IN ('open','in_progress') ORDER BY module, impact_score DESC LIMIT 200`, [s.id]);
    const done30 = (await one(`SELECT COUNT(*)::int n FROM tasks WHERE site_id=$1 AND status='done' AND updated_at > now() - interval '30 days'`, [s.id])).n;
    const keywords = await many(`SELECT keyword, search_volume, last_position, last_url, volume_source FROM keywords WHERE site_id=$1 AND tracked ORDER BY last_position NULLS LAST`, [s.id]);
    const vis = await many('SELECT day, value, top10, is_test FROM visibility_snapshots WHERE site_id=$1 ORDER BY day DESC LIMIT 12', [s.id]);
    const geoAudit = await one('SELECT score, created_at, breakdown->\'categories\' AS categories FROM geo_audits WHERE site_id=$1 ORDER BY created_at DESC LIMIT 1', [s.id]);
    const geoVis = await many(`SELECT provider, mode, COUNT(*)::int answers, COUNT(*) FILTER (WHERE brand_mentioned)::int mentioned, COUNT(*) FILTER (WHERE site_cited)::int cited FROM geo_observations WHERE site_id=$1 AND created_at > now() - interval '30 days' GROUP BY 1,2`, [s.id]);
    return { site: publicSite(s), client: client?.name, generated_at: new Date().toISOString(), crawl, tasks, done30, keywords, visibility: vis.reverse(), geoAudit, geoVis, visibilityFormula: rk.VISIBILITY_FORMULA, geoDisclaimer: geo.GEO_DISCLAIMER };
  });
}
