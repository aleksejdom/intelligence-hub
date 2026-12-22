// MCP-Server (Model Context Protocol, Streamable HTTP, zustandslos) – verbindet KI-Assistenten wie Claude direkt mit dem Hub.
// Aktiv nur, wenn MCP_TOKEN gesetzt ist. Zugriff per „Authorization: Bearer <Token>“ oder über die geheime Adresse /mcp/<Token>.
// Lesende Werkzeuge liefern nur gespeicherte Daten; kostenpflichtige Abfragen (DataForSEO) laufen ausschließlich mit confirm=true
// und unterliegen weiterhin der Budgetkontrolle des Hubs.
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, one, many } from '../lib/db.js';
import { config } from '../lib/config.js';
import { enqueue } from '../jobs/queue.js';
import { logInfo, logWarn } from '../lib/log.js';
import { bareHost } from '../services/crawler.js';
import * as budget from '../services/budget.js';
import * as dfs from '../services/dataforseo.js';
import * as rk from '../services/rankings.js';
import * as geo from '../services/geo.js';
import * as kw from '../services/keywords.js';
import { providerStatus, PROVIDERS } from '../services/geoProviders.js';

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'intelligence-hub', title: 'Intelligence Hub – SEO & GEO', version: process.env.APP_VERSION || 'dev' };
const INSTRUCTIONS = 'Intelligence Hub: internes SEO- und GEO-Tool. Zuerst list_sites aufrufen; alle weiteren Werkzeuge nehmen als "site" die ID, die Domain oder den Namen einer Website. ' +
  'Lesende Werkzeuge kosten nichts. start_rank_check, fetch_search_volume und run_geo_prompt verursachen DataForSEO-Kosten: ohne confirm=true liefern sie nur die Kostenschätzung – vor confirm=true den Nutzer fragen. ' +
  'Positionen stammen aus dem letzten Ranking-Check (last_checked beachten); "indexable" ist die technische Indexierbarkeit laut eigenem Crawl, kein Google-Indexstatus.';

const toolError = msg => Object.assign(new Error(msg), { tool: true });
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function resolveSite(ref) {
  const v = String(ref || '').trim();
  if (!v) throw toolError('Parameter "site" fehlt. Mit list_sites die verfügbaren Websites abrufen.');
  if (uuidRe.test(v)) {
    const s = await one('SELECT * FROM sites WHERE id=$1', [v]);
    if (!s) throw toolError('Website nicht gefunden.');
    return s;
  }
  const host = bareHost(v.replace(/^https?:\/\//i, '').split('/')[0]);
  const rows = await many('SELECT * FROM sites WHERE host=$1 OR lower(name)=lower($2) ORDER BY created_at', [host, v]);
  if (rows.length === 1) return rows[0];
  if (rows.length > 1) throw toolError(`"${v}" ist nicht eindeutig (${rows.map(r => `${r.name} = ${r.id}`).join(', ')}). Bitte die ID verwenden.`);
  const like = await many('SELECT * FROM sites WHERE host ILIKE $1 OR name ILIKE $1 ORDER BY created_at LIMIT 5', [`%${v}%`]);
  if (like.length === 1) return like[0];
  throw toolError(like.length ? `"${v}" ist nicht eindeutig: ${like.map(r => `${r.name} (${r.host}) = ${r.id}`).join(', ')}` : `Keine Website zu "${v}" gefunden. Mit list_sites die verfügbaren Websites abrufen.`);
}

const siteArg = { site: z.string().min(1).max(300).describe('ID, Domain oder Name der Website (siehe list_sites)') };
const siteProp = { site: { type: 'string', description: 'ID, Domain oder Name der Website (siehe list_sites)' } };
const ro = title => ({ title, readOnlyHint: true, destructiveHint: false, openWorldHint: false });
const rw = (title, extra = {}) => ({ title, readOnlyHint: false, destructiveHint: false, openWorldHint: false, ...extra });

const TOOLS = [
  {
    name: 'list_sites', annotations: ro('Websites auflisten'),
    description: 'Alle Websites im Hub mit Kunde, letztem Crawl, GEO-Score, offenen Aufgaben, Anzahl getrackter Keywords und Sichtbarkeit. Außerdem der Budgetstand. Startpunkt für alle weiteren Abfragen.',
    inputSchema: { type: 'object', properties: {} }, args: z.object({}),
    async run() {
      const sites = await many(`SELECT s.id, s.name, s.url, s.host, c.name AS client, s.rank_frequency, s.wp_connected_at IS NOT NULL AS wordpress_connected,
          (SELECT row_to_json(x) FROM (SELECT status, finished_at, pages_crawled FROM crawls WHERE site_id=s.id ORDER BY created_at DESC LIMIT 1) x) AS last_crawl,
          (SELECT score FROM geo_audits WHERE site_id=s.id ORDER BY created_at DESC LIMIT 1) AS geo_score,
          (SELECT COUNT(*)::int FROM tasks WHERE site_id=s.id AND module='seo' AND status IN ('open','in_progress')) AS seo_tasks_open,
          (SELECT COUNT(*)::int FROM tasks WHERE site_id=s.id AND module='geo' AND status IN ('open','in_progress')) AS geo_tasks_open,
          (SELECT COUNT(*)::int FROM keywords WHERE site_id=s.id AND tracked) AS tracked_keywords,
          (SELECT MAX(last_checked) FROM keywords WHERE site_id=s.id) AS rankings_last_checked,
          (SELECT row_to_json(v) FROM (SELECT value, day, top3, top10, top20, is_test FROM visibility_snapshots WHERE site_id=s.id ORDER BY day DESC LIMIT 1) v) AS visibility
        FROM sites s JOIN clients c ON c.id=s.client_id ORDER BY c.name, s.name`);
      return { sites, budget: { seo: await budget.status('seo'), geo: await budget.status('geo') }, dataforseo_mode: await dfs.mode() };
    }
  },
  {
    name: 'get_site_overview', annotations: ro('SEO- & GEO-Überblick einer Website'),
    description: 'Überblick einer Website: Seitenzahlen aus dem letzten Crawl (indexierbar, Fehler, Weiterleitungen), SEO-Health, offene Probleme nach Art, Sichtbarkeitsverlauf, Ranking-Verteilung, GEO-Score mit Kategorien und KI-Sichtbarkeit je Anbieter.',
    inputSchema: { type: 'object', properties: siteProp, required: ['site'] }, args: z.object(siteArg),
    async run(a) {
      const s = await resolveSite(a.site);
      const crawl = await one(`SELECT id, status, finished_at, pages_crawled, sitemaps FROM crawls WHERE site_id=$1 AND status='complete' ORDER BY finished_at DESC LIMIT 1`, [s.id]);
      const running = await one(`SELECT id, status, created_at, pages_crawled FROM crawls WHERE site_id=$1 AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1`, [s.id]);
      const pages = crawl ? await one(`SELECT COUNT(*)::int total, COUNT(*) FILTER (WHERE is_html)::int html, COUNT(*) FILTER (WHERE indexable)::int indexable,
          COUNT(*) FILTER (WHERE is_html AND NOT indexable)::int non_indexable, COUNT(*) FILTER (WHERE status_code >= 400 OR error IS NOT NULL)::int errors,
          COUNT(*) FILTER (WHERE status_code BETWEEN 300 AND 399 OR jsonb_array_length(COALESCE(redirect_chain,'[]'))>0)::int redirects,
          COUNT(*) FILTER (WHERE indexable AND NOT in_sitemap)::int indexable_not_in_sitemap, ROUND(AVG(word_count) FILTER (WHERE indexable))::int avg_words, ROUND(AVG(load_ms))::int avg_load_ms
        FROM pages WHERE crawl_id=$1`, [crawl.id]) : null;
      const issues = await many(`SELECT module, code, problem, priority, COUNT(*)::int AS count FROM tasks WHERE site_id=$1 AND status IN ('open','in_progress') GROUP BY 1,2,3,4
        ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, count DESC`, [s.id]);
      const seoIssues = issues.filter(i => i.module === 'seo');
      const health = pages?.html ? Math.max(0, Math.round(100 - (seoIssues.reduce((sum, i) => sum + i.count * (i.priority === 'high' ? 3 : i.priority === 'medium' ? 1.5 : 0.5), 0) / pages.html) * 4)) : null;
      const ranks = await one(`SELECT COUNT(*)::int tracked, COUNT(*) FILTER (WHERE last_checked IS NOT NULL)::int checked, COUNT(*) FILTER (WHERE last_position <= 3)::int top3,
          COUNT(*) FILTER (WHERE last_position <= 10)::int top10, COUNT(*) FILTER (WHERE last_position <= 20)::int top20, COUNT(*) FILTER (WHERE last_checked IS NOT NULL AND last_position IS NULL)::int not_ranking,
          MAX(last_checked) AS last_checked FROM keywords WHERE site_id=$1 AND tracked`, [s.id]);
      const visibility = await many('SELECT day, value, keywords, top3, top10, top20, is_test FROM visibility_snapshots WHERE site_id=$1 ORDER BY day DESC LIMIT 12', [s.id]);
      const geoAudit = await one(`SELECT score, pages, created_at, breakdown->'categories' AS categories FROM geo_audits WHERE site_id=$1 ORDER BY created_at DESC LIMIT 1`, [s.id]);
      const geoVisibility = await many(`SELECT provider, mode, COUNT(*)::int AS answers, COUNT(*) FILTER (WHERE brand_mentioned)::int AS brand_mentioned, COUNT(*) FILTER (WHERE site_cited)::int AS site_cited, MAX(created_at) AS last_answer
        FROM geo_observations WHERE site_id=$1 GROUP BY 1,2 ORDER BY 1,2`, [s.id]);
      return {
        site: { id: s.id, name: s.name, url: s.url, brand_terms: s.brand_terms, language: s.language_code, location: s.location_name, device: s.device, rank_depth: s.rank_depth, rank_frequency: s.rank_frequency, gsc_property: s.gsc_property },
        last_crawl: crawl, crawl_in_progress: running, pages, seo_health: health, open_issues: issues, rankings: ranks, visibility: visibility.reverse(), visibility_formula: rk.VISIBILITY_FORMULA,
        geo_audit: geoAudit, geo_visibility: geoVisibility, geo_disclaimer: geo.GEO_DISCLAIMER
      };
    }
  },
  {
    name: 'get_keywords', annotations: ro('Keywords & Rankings'),
    description: 'Keywords einer Website mit Suchvolumen, letzter Google-Position, rankender URL, Ziel-URL, Zeitpunkt des letzten Checks und den letzten Positionen (history, neueste zuletzt). position=null nach einem Check heißt: nicht innerhalb der geprüften Tiefe gefunden.',
    inputSchema: { type: 'object', properties: { ...siteProp, tracked_only: { type: 'boolean', description: 'Nur getrackte Keywords (Standard: true)' }, search: { type: 'string', description: 'Nur Keywords, die diesen Text enthalten' }, limit: { type: 'integer', description: 'Maximale Anzahl (Standard 200, max. 1000)' } }, required: ['site'] },
    args: z.object({ ...siteArg, tracked_only: z.boolean().optional(), search: z.string().max(180).optional(), limit: z.number().int().min(1).max(1000).optional() }),
    async run(a) {
      const s = await resolveSite(a.site);
      const rows = await many(`SELECT k.id, k.keyword, k.tracked, k.tags, k.search_volume, k.keyword_difficulty, k.last_position AS position, k.last_url AS ranking_url, k.target_url, k.last_checked, k.source, k.volume_source,
          (SELECT json_agg(json_build_object('position', x.position, 'date', x.created_at::date, 'test', x.is_test) ORDER BY x.created_at) FROM (SELECT position, created_at, is_test FROM rank_checks rc WHERE rc.keyword_id=k.id AND rc.status='complete' ORDER BY created_at DESC LIMIT 8) x) AS history
        FROM keywords k WHERE k.site_id=$1 AND ($2::boolean IS FALSE OR k.tracked) AND ($3::text IS NULL OR k.keyword ILIKE '%' || $3 || '%')
        ORDER BY k.tracked DESC, k.last_position NULLS LAST, k.search_volume DESC NULLS LAST, k.keyword LIMIT $4`, [s.id, a.tracked_only ?? true, a.search || null, a.limit || 200]);
      const pending = (await one(`SELECT COUNT(*)::int n FROM rank_checks WHERE site_id=$1 AND status='queued'`, [s.id])).n;
      return { site: s.name, count: rows.length, rank_checks_pending: pending, keywords: rows.map(k => ({ ...k, target_mismatch: !!(k.target_url && k.ranking_url && k.target_url.replace(/\/$/, '') !== k.ranking_url.replace(/\/$/, '')) })) };
    }
  },
  {
    name: 'get_pages', annotations: ro('Seiten aus dem letzten Crawl'),
    description: 'Seiten aus dem letzten abgeschlossenen Crawl: Statuscode, technische Indexierbarkeit (indexable), Meta-Robots, Canonical, in Sitemap, Title, Wortzahl, offene Aufgaben. "indexable" stammt aus dem eigenen Crawl und ist kein Google-Indexstatus.',
    inputSchema: { type: 'object', properties: { ...siteProp, filter: { type: 'string', enum: ['all', 'not_indexable', 'errors', 'not_in_sitemap', 'with_tasks'], description: 'Standard: all' }, search: { type: 'string', description: 'Nur URLs/Titel, die diesen Text enthalten' }, limit: { type: 'integer', description: 'Standard 200, max. 1000' } }, required: ['site'] },
    args: z.object({ ...siteArg, filter: z.enum(['all', 'not_indexable', 'errors', 'not_in_sitemap', 'with_tasks']).optional(), search: z.string().max(300).optional(), limit: z.number().int().min(1).max(1000).optional() }),
    async run(a) {
      const s = await resolveSite(a.site);
      const crawl = await one(`SELECT id, finished_at, pages_crawled FROM crawls WHERE site_id=$1 AND status='complete' ORDER BY finished_at DESC LIMIT 1`, [s.id]);
      if (!crawl) return { site: s.name, crawl: null, note: 'Noch kein abgeschlossener Crawl. Mit start_crawl einen Crawl starten.', pages: [] };
      const cond = { all: 'true', not_indexable: 'p.is_html AND NOT COALESCE(p.indexable,false)', errors: '(p.status_code >= 400 OR p.error IS NOT NULL)', not_in_sitemap: 'p.indexable AND NOT p.in_sitemap', with_tasks: 'true' }[a.filter || 'all'];
      let pages = await many(`SELECT p.url, p.final_url, p.status_code, p.indexable, p.meta_robots, p.x_robots_tag, p.robots_blocked, p.canonical, p.in_sitemap, p.depth, p.title, p.meta_description, p.h1, p.word_count,
          p.links_internal, p.schema_types, p.load_ms, p.error,
          (SELECT COUNT(*)::int FROM tasks t WHERE t.site_id=p.site_id AND t.url=p.url AND t.status IN ('open','in_progress')) AS open_tasks
        FROM pages p WHERE p.crawl_id=$1 AND ${cond} AND ($2::text IS NULL OR p.url ILIKE '%' || $2 || '%' OR p.title ILIKE '%' || $2 || '%') ORDER BY p.depth NULLS LAST, p.url LIMIT $3`, [crawl.id, a.search || null, a.limit || 200]);
      if (a.filter === 'with_tasks') pages = pages.filter(p => p.open_tasks > 0);
      return { site: s.name, crawl: { finished_at: crawl.finished_at, pages_crawled: crawl.pages_crawled }, count: pages.length, pages };
    }
  },
  {
    name: 'get_tasks', annotations: ro('Optimierungsaufgaben'),
    description: 'Optimierungsaufgaben (SEO und GEO) einer Website: Problem, betroffene URL, aktueller Zustand, Empfehlung, Priorität, Status. Sortiert nach Wirkung.',
    inputSchema: { type: 'object', properties: { ...siteProp, module: { type: 'string', enum: ['seo', 'geo'] }, status: { type: 'string', enum: ['open', 'done', 'ignored', 'all'], description: 'open = offen + in Arbeit (Standard)' }, priority: { type: 'string', enum: ['high', 'medium', 'low'] }, url: { type: 'string', description: 'Nur Aufgaben zu dieser URL (Teiltext genügt)' }, limit: { type: 'integer', description: 'Standard 100, max. 500' } }, required: ['site'] },
    args: z.object({ ...siteArg, module: z.enum(['seo', 'geo']).optional(), status: z.enum(['open', 'done', 'ignored', 'all']).optional(), priority: z.enum(['high', 'medium', 'low']).optional(), url: z.string().max(2000).optional(), limit: z.number().int().min(1).max(500).optional() }),
    async run(a) {
      const s = await resolveSite(a.site);
      const st = { open: ['open', 'in_progress'], done: ['done'], ignored: ['ignored'], all: ['open', 'in_progress', 'done', 'ignored'] }[a.status || 'open'];
      const where = `site_id=$1 AND status = ANY($2) AND ($3::text IS NULL OR module=$3) AND ($4::text IS NULL OR priority=$4) AND ($5::text IS NULL OR url ILIKE '%' || $5 || '%')`;
      const params = [s.id, st, a.module || null, a.priority || null, a.url || null];
      const total = (await one(`SELECT COUNT(*)::int n FROM tasks WHERE ${where}`, params)).n;
      const tasks = await many(`SELECT id, module, priority, status, url, element, current_state, problem, keyword, recommendation, reasoning, note, impact_score, created_at, updated_at FROM tasks WHERE ${where}
        ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'open' THEN 1 ELSE 2 END, impact_score DESC, created_at LIMIT $6`, [...params, a.limit || 100]);
      return { site: s.name, total, returned: tasks.length, tasks };
    }
  },
  {
    name: 'get_geo', annotations: ro('GEO: KI-Sichtbarkeit'),
    description: 'GEO-Daten einer Website: letzter GEO-Audit (Score, Kategorien), Prompts mit letzter Beobachtung, KI-Sichtbarkeit je Anbieter, häufigste genannte Marken und zitierte Quellen, verfügbare Anbieter. Mit include_answers auch die letzten Antworttexte (gekürzt).',
    inputSchema: { type: 'object', properties: { ...siteProp, include_answers: { type: 'boolean', description: 'Letzte KI-Antworten mitliefern (Standard: false)' } }, required: ['site'] },
    args: z.object({ ...siteArg, include_answers: z.boolean().optional() }),
    async run(a) {
      const s = await resolveSite(a.site);
      const audit = await one(`SELECT score, pages, created_at, breakdown->'categories' AS categories FROM geo_audits WHERE site_id=$1 ORDER BY created_at DESC LIMIT 1`, [s.id]);
      const prompts = await many(`SELECT p.id, p.prompt, p.topic, p.active, (SELECT COUNT(*)::int FROM geo_observations o WHERE o.prompt_id=p.id) AS observations,
          (SELECT row_to_json(x) FROM (SELECT provider, mode, brand_mentioned, site_cited, created_at FROM geo_observations o WHERE o.prompt_id=p.id ORDER BY created_at DESC LIMIT 1) x) AS last
        FROM geo_prompts p WHERE p.site_id=$1 ORDER BY p.created_at`, [s.id]);
      const byProvider = await many(`SELECT provider, mode, COUNT(*)::int AS answers, COUNT(*) FILTER (WHERE brand_mentioned)::int AS brand_mentioned, COUNT(*) FILTER (WHERE site_cited)::int AS site_cited, MAX(created_at) AS last_answer
        FROM geo_observations WHERE site_id=$1 GROUP BY 1,2 ORDER BY 1,2`, [s.id]);
      const mentions = await many(`SELECT m->>'name' AS name, m->>'type' AS type, COUNT(*)::int AS count FROM geo_observations o, jsonb_array_elements(o.mentions) m WHERE o.site_id=$1 GROUP BY 1,2 ORDER BY count DESC LIMIT 30`, [s.id]);
      const citations = await many(`SELECT c->>'domain' AS domain, COUNT(*)::int AS count FROM geo_observations o, jsonb_array_elements(o.citations) c WHERE o.site_id=$1 GROUP BY 1 ORDER BY count DESC LIMIT 30`, [s.id]);
      const out = { site: s.name, audit, prompts, visibility_by_provider: byProvider, top_mentions: mentions, top_cited_domains: citations, providers: await providerStatus(), disclaimer: geo.GEO_DISCLAIMER };
      if (a.include_answers) out.latest_answers = await many(`SELECT o.id, p.prompt, o.provider, o.mode, o.brand_mentioned, o.site_cited, o.created_at, left(o.answer_raw, 1500) AS answer, o.citations
        FROM geo_observations o LEFT JOIN geo_prompts p ON p.id=o.prompt_id WHERE o.site_id=$1 ORDER BY o.created_at DESC LIMIT 20`, [s.id]);
      return out;
    }
  },
  {
    name: 'get_costs', annotations: ro('API-Kosten & Budget'),
    description: 'Budgetstand des laufenden Monats für SEO und GEO (DataForSEO) und die laufenden Hintergrundjobs.',
    inputSchema: { type: 'object', properties: {} }, args: z.object({}),
    async run() {
      return {
        seo: await budget.status('seo'), geo: await budget.status('geo'), dataforseo_mode: await dfs.mode(),
        jobs: await many(`SELECT type, status, created_at, finished_at, last_error FROM jobs WHERE status IN ('queued','running') OR created_at > now() - interval '1 day' ORDER BY created_at DESC LIMIT 30`)
      };
    }
  },
  {
    name: 'set_keyword_target_url', annotations: rw('Ziel-URL eines Keywords setzen', { idempotentHint: true }),
    description: 'Setzt (oder löscht mit target_url=null) die Ziel-URL eines Keywords – die Seite, die für das Keyword ranken soll. Das Keyword per keyword_id oder per site + keyword angeben.',
    inputSchema: { type: 'object', properties: { keyword_id: { type: 'string' }, ...siteProp, keyword: { type: 'string', description: 'Exaktes Keyword (zusammen mit site)' }, target_url: { type: ['string', 'null'], description: 'Vollständige URL oder null zum Entfernen' } }, required: ['target_url'] },
    args: z.object({ keyword_id: z.string().uuid().optional(), site: z.string().max(300).optional(), keyword: z.string().max(180).optional(), target_url: z.string().url().max(2000).nullable() }),
    async run(a) {
      let k;
      if (a.keyword_id) k = await one('SELECT * FROM keywords WHERE id=$1', [a.keyword_id]);
      else {
        if (!a.site || !a.keyword) throw toolError('Entweder keyword_id oder site + keyword angeben.');
        const s = await resolveSite(a.site);
        k = await one('SELECT * FROM keywords WHERE site_id=$1 AND keyword=$2', [s.id, a.keyword.trim().toLowerCase()]);
      }
      if (!k) throw toolError('Keyword nicht gefunden. Mit get_keywords prüfen oder mit add_keywords anlegen.');
      if (a.target_url) {
        const s = await one('SELECT host FROM sites WHERE id=$1', [k.site_id]);
        if (bareHost(new URL(a.target_url).hostname) !== s.host) throw toolError(`Die Ziel-URL muss zur Website gehören (${s.host}).`);
      }
      const r = await one('UPDATE keywords SET target_url=$2 WHERE id=$1 RETURNING id, keyword, target_url, last_position AS position, last_url AS ranking_url', [k.id, a.target_url]);
      return { updated: r, previous_target_url: k.target_url };
    }
  },
  {
    name: 'add_keywords', annotations: rw('Keywords hinzufügen'),
    description: 'Fügt einer Website Keywords zum Tracking hinzu (kostenlos; Kosten entstehen erst beim Ranking-Check). Vorhandene Keywords bleiben unverändert. Optional eine gemeinsame Ziel-URL.',
    inputSchema: { type: 'object', properties: { ...siteProp, keywords: { type: 'array', items: { type: 'string' }, description: '1–200 Keywords' }, target_url: { type: 'string', description: 'Optionale Ziel-URL für alle neuen Keywords' } }, required: ['site', 'keywords'] },
    args: z.object({ ...siteArg, keywords: z.array(z.string().trim().min(1).max(180)).min(1).max(200), target_url: z.string().url().max(2000).optional() }),
    async run(a) {
      const s = await resolveSite(a.site);
      if (a.target_url && bareHost(new URL(a.target_url).hostname) !== s.host) throw toolError(`Die Ziel-URL muss zur Website gehören (${s.host}).`);
      const added = [], existing = [];
      for (const k of [...new Set(a.keywords.map(x => x.toLowerCase()))]) {
        const r = await one(`INSERT INTO keywords(site_id, keyword, tracked, target_url) VALUES ($1,$2,true,$3) ON CONFLICT (site_id, keyword) DO NOTHING RETURNING id`, [s.id, k, a.target_url || null]);
        (r ? added : existing).push(k);
      }
      return { site: s.name, added, already_existing: existing };
    }
  },
  {
    name: 'update_task', annotations: rw('Aufgabe aktualisieren', { idempotentHint: true }),
    description: 'Ändert Status und/oder Notiz einer Aufgabe (z. B. nach einer Umsetzung auf "done").',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' }, status: { type: 'string', enum: ['open', 'in_progress', 'done', 'ignored'] }, note: { type: 'string', description: 'Notiz (ersetzt die bisherige)' } }, required: ['task_id'] },
    args: z.object({ task_id: z.string().uuid(), status: z.enum(['open', 'in_progress', 'done', 'ignored']).optional(), note: z.string().max(2000).optional() }),
    async run(a) {
      if (!a.status && a.note === undefined) throw toolError('status oder note angeben.');
      const r = await one(`UPDATE tasks SET status=COALESCE($2,status), note=COALESCE($3,note), auto_resolved=false, updated_at=now() WHERE id=$1 RETURNING id, module, status, url, problem, note`, [a.task_id, a.status || null, a.note ?? null]);
      if (!r) throw toolError('Aufgabe nicht gefunden.');
      return { updated: r };
    }
  },
  {
    name: 'add_geo_prompts', annotations: rw('GEO-Prompts hinzufügen'),
    description: 'Legt GEO-Prompts an (Fragen, die Nutzer einer KI stellen würden). Kostenlos; Kosten entstehen erst bei run_geo_prompt.',
    inputSchema: { type: 'object', properties: { ...siteProp, prompts: { type: 'array', items: { type: 'object', properties: { prompt: { type: 'string' }, topic: { type: 'string' } }, required: ['prompt'] }, description: '1–50 Prompts' } }, required: ['site', 'prompts'] },
    args: z.object({ ...siteArg, prompts: z.array(z.object({ prompt: z.string().trim().min(3).max(500), topic: z.string().max(120).optional() })).min(1).max(50) }),
    async run(a) {
      const s = await resolveSite(a.site);
      const added = [];
      for (const p of a.prompts) {
        const r = await one(`INSERT INTO geo_prompts(site_id, prompt, topic, source) VALUES ($1,$2,$3,'manual') ON CONFLICT DO NOTHING RETURNING id, prompt, topic`, [s.id, p.prompt, p.topic || null]);
        if (r) added.push(r);
      }
      return { site: s.name, added, skipped_existing: a.prompts.length - added.length };
    }
  },
  {
    name: 'start_crawl', annotations: rw('Crawl starten', { openWorldHint: true }),
    description: 'Startet einen neuen Crawl der Website mit anschließendem SEO- und GEO-Audit (eigener Crawler, keine API-Kosten). Läuft im Hintergrund; Ergebnis später mit get_site_overview abrufen.',
    inputSchema: { type: 'object', properties: siteProp, required: ['site'] }, args: z.object(siteArg),
    async run(a) {
      const s = await resolveSite(a.site);
      const running = await one(`SELECT id, status, created_at FROM crawls WHERE site_id=$1 AND status IN ('queued','running') AND created_at > now() - interval '2 hours'`, [s.id]);
      if (running) return { site: s.name, already_running: true, crawl: running };
      const c = await one('INSERT INTO crawls(site_id) VALUES ($1) RETURNING id', [s.id]);
      await enqueue('crawl', { crawlId: c.id, siteId: s.id }, { maxAttempts: 1 });
      return { site: s.name, started: true, crawl_id: c.id, note: `Crawl läuft im Hintergrund (bis zu ${s.crawl_limit} Seiten).` };
    }
  },
  {
    name: 'start_rank_check', annotations: rw('Ranking-Check starten (kostenpflichtig)', { openWorldHint: true }),
    description: 'KOSTENPFLICHTIG (DataForSEO, SEO-Budget): prüft die Google-Positionen der getrackten Keywords. Ohne confirm=true wird nur die Kostenschätzung geliefert. Vor confirm=true die Zustimmung des Nutzers einholen. Ergebnisse liegen nach einigen Minuten vor (get_keywords).',
    inputSchema: { type: 'object', properties: { ...siteProp, keyword_ids: { type: 'array', items: { type: 'string' }, description: 'Optional: nur diese Keywords' }, confirm: { type: 'boolean', description: 'true = Abfrage wirklich auslösen' } }, required: ['site'] },
    args: z.object({ ...siteArg, keyword_ids: z.array(z.string().uuid()).max(500).optional(), confirm: z.boolean().optional() }),
    async run(a) {
      const s = await resolveSite(a.site);
      const count = (await one(`SELECT COUNT(*)::int n FROM keywords WHERE site_id=$1 AND tracked AND ($2::uuid[] IS NULL OR id = ANY($2))`, [s.id, a.keyword_ids || null])).n;
      if (!count) throw toolError('Keine getrackten Keywords für diese Auswahl.');
      const estimate = Math.round(dfs.estimate('serp', { depth: s.rank_depth, count }) * 10000) / 10000;
      const st = await budget.status('seo');
      const m = await dfs.mode();
      const allowed = m === 'test' || (m !== 'unconfigured' && !st.blocked && st.used + estimate <= st.budget);
      const info = { site: s.name, keywords: count, depth: s.rank_depth, estimate_usd: estimate, budget: st, dataforseo_mode: m, allowed };
      if (!a.confirm) return { ...info, started: false, note: 'Nur Kostenschätzung. Zum Auslösen nach Zustimmung des Nutzers erneut mit confirm=true aufrufen.' };
      if (!allowed) throw toolError(m === 'unconfigured' ? 'DataForSEO ist nicht konfiguriert.' : `Budget reicht nicht: geschätzt ${estimate} USD, verfügbar ${st.remaining} USD.`);
      const r = await rk.queueRankChecks(s.id, { keywordIds: a.keyword_ids || null });
      await enqueue('rank_collect', {}, { delaySec: m === 'test' ? 1 : 120, dedupeKey: 'rank_collect' });
      await logInfo(`MCP: Ranking-Check für ${s.name} ausgelöst (${r.queued} Keywords)`);
      return { ...info, started: true, queued: r.queued, note: 'Ergebnisse in einigen Minuten über get_keywords.' };
    }
  },
  {
    name: 'fetch_search_volume', annotations: rw('Suchvolumen abrufen (kostenpflichtig)', { openWorldHint: true }),
    description: 'KOSTENPFLICHTIG (DataForSEO Keywords Data, SEO-Budget): ruft das monatliche Suchvolumen (Google Ads) für alle Keywords einer Website ab, die noch kein oder ein veraltetes Volumen haben. Werte aus anderen Projekten mit gleichem Standort werden kostenlos übernommen. Ohne confirm=true wird nur die Kostenschätzung geliefert. Vor confirm=true die Zustimmung des Nutzers einholen. Ergebnisse liegen nach einigen Minuten vor (get_keywords).',
    inputSchema: { type: 'object', properties: { ...siteProp, force: { type: 'boolean', description: 'true = auch vorhandene Volumen neu abrufen' }, confirm: { type: 'boolean', description: 'true = Abfrage wirklich auslösen' } }, required: ['site'] },
    args: z.object({ ...siteArg, force: z.boolean().optional(), confirm: z.boolean().optional() }),
    async run(a) {
      const s = await resolveSite(a.site);
      const count = (await one(`SELECT COUNT(*)::int n FROM keywords WHERE site_id=$1 AND (${a.force ? 'true' : `search_volume IS NULL OR volume_updated < now() - interval '30 days'`})`, [s.id])).n;
      if (!count) return { site: s.name, keywords: 0, started: false, note: 'Alle Keywords haben bereits ein aktuelles Suchvolumen.' };
      const estimate = Math.round(dfs.estimate('search_volume', { count }) * 10000) / 10000;
      const st = await budget.status('seo');
      const m = await dfs.mode();
      const allowed = m === 'test' || (m !== 'unconfigured' && !st.blocked && st.used + estimate <= st.budget);
      const info = { site: s.name, keywords: count, estimate_usd: estimate, estimate_note: 'Höchstwert; aus anderen Projekten übernommene Werte kosten nichts.', budget: st, dataforseo_mode: m, allowed };
      if (!a.confirm) return { ...info, started: false, note: 'Nur Kostenschätzung. Zum Auslösen nach Zustimmung des Nutzers erneut mit confirm=true aufrufen.' };
      if (!allowed) throw toolError(m === 'unconfigured' ? 'DataForSEO ist nicht konfiguriert.' : `Budget reicht nicht: geschätzt ${estimate} USD, verfügbar ${st.remaining} USD.`);
      const r = await kw.requestSearchVolume(s.id, { force: !!a.force });
      await logInfo(`MCP: Suchvolumen für ${s.name} angefragt (${r.requested} neu, ${r.reused} aus Cache)`);
      return { ...info, started: true, requested: r.requested, reused: r.reused, test: !!r.test, note: r.requested ? 'Ergebnisse in einigen Minuten über get_keywords.' : 'Alle Werte aus dem Cache übernommen.' };
    }
  },
  {
    name: 'run_geo_prompt', annotations: rw('GEO-Prompt abfragen (kostenpflichtig)', { openWorldHint: true }),
    description: 'KOSTENPFLICHTIG (DataForSEO, GEO-Budget): fragt einen GEO-Prompt bei einem KI-Anbieter ab (chatgpt, gemini, perplexity, google_ai_overview). Nur möglich, wenn kostenpflichtiges GEO-Monitoring in den Hub-Einstellungen freigegeben ist. Ohne confirm=true wird nur geprüft, ob die Abfrage möglich wäre.',
    inputSchema: { type: 'object', properties: { prompt_id: { type: 'string' }, provider: { type: 'string', enum: ['chatgpt', 'gemini', 'perplexity', 'google_ai_overview'] }, confirm: { type: 'boolean', description: 'true = Abfrage wirklich auslösen' } }, required: ['prompt_id', 'provider'] },
    args: z.object({ prompt_id: z.string().uuid(), provider: z.enum(['chatgpt', 'gemini', 'perplexity', 'google_ai_overview']), confirm: z.boolean().optional() }),
    async run(a) {
      const p = await one('SELECT p.id, p.prompt, s.name AS site FROM geo_prompts p JOIN sites s ON s.id=p.site_id WHERE p.id=$1', [a.prompt_id]);
      if (!p) throw toolError('Prompt nicht gefunden (IDs über get_geo).');
      const st = (await providerStatus()).find(x => x.id === a.provider);
      const info = { prompt: p.prompt, site: p.site, provider: st.label, available: st.available, reason: st.reason, budget: await budget.status('geo') };
      if (!a.confirm) return { ...info, started: false, note: 'Nur Prüfung. Zum Auslösen nach Zustimmung des Nutzers erneut mit confirm=true aufrufen.' };
      if (!st.available || !PROVIDERS[a.provider]) throw toolError(`${st.label}: ${st.reason}`);
      const jobId = await enqueue('geo_run', { providerId: a.provider, promptId: p.id }, { maxAttempts: 1 });
      await logInfo(`MCP: GEO-Abfrage ${st.label} für „${p.prompt.slice(0, 80)}“ ausgelöst`);
      return { ...info, started: true, job_id: jobId, note: 'Ergebnis in Kürze über get_geo (include_answers=true).' };
    }
  }
];
const TOOL_MAP = new Map(TOOLS.map(t => [t.name, t]));

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });

/** Verarbeitet eine JSON-RPC-Nachricht; gibt die Antwort zurück oder null (Benachrichtigung ohne Antwort). */
export async function handleRpc(msg) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Ungültige Anfrage');
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null;                       // Benachrichtigungen (notifications/initialized usw.)
  switch (method) {
    case 'initialize': {
      const wanted = params?.protocolVersion;
      return rpcResult(id, { protocolVersion: PROTOCOL_VERSIONS.includes(wanted) ? wanted : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case 'ping': return rpcResult(id, {});
    case 'tools/list': return rpcResult(id, { tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, title: annotations.title, description, inputSchema, annotations })) });
    case 'tools/call': {
      const tool = TOOL_MAP.get(params?.name);
      if (!tool) return rpcError(id, -32602, `Unbekanntes Werkzeug: ${params?.name}`);
      try {
        const args = tool.args.parse(params.arguments ?? {});
        const data = await tool.run(args);
        return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false });
      } catch (e) {
        let text;
        if (e instanceof z.ZodError) text = 'Ungültige Eingabe – ' + e.issues.map(i => `${i.path.join('.') || 'Eingabe'}: ${i.message}`).join('; ');
        else if (e.tool || (e.status && e.status < 500)) text = e.message;
        else { text = 'Interner Fehler im Intelligence Hub (Details im Fehlerprotokoll).'; await logWarn(`MCP-Werkzeug ${tool.name} fehlgeschlagen`, { error: e.message }); }
        return rpcResult(id, { content: [{ type: 'text', text }], isError: true });
      }
    }
    case 'resources/list': return rpcResult(id, { resources: [] });
    case 'prompts/list': return rpcResult(id, { prompts: [] });
    default: return rpcError(id, -32601, `Methode nicht unterstützt: ${method}`);
  }
}

const sameToken = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

export default async function mcpRoutes(app) {
  if (!config.mcpToken) return;                                             // ohne Token gibt es keinen MCP-Endpunkt
  const authorized = req => {
    const h = String(req.headers.authorization || '');
    const bearer = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : '';
    const supplied = bearer || req.params.token || String(req.headers['x-api-key'] || '');
    return !!supplied && sameToken(supplied, config.mcpToken);
  };
  const post = async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (!authorized(req)) return reply.code(401).send(rpcError(null, -32001, 'Nicht autorisiert'));
    const body = req.body;
    if (Array.isArray(body)) {
      if (!body.length || body.length > 20) return reply.code(400).send(rpcError(null, -32600, 'Ungültiger Stapel'));
      const out = (await Promise.all(body.map(handleRpc))).filter(Boolean);
      return out.length ? reply.send(out) : reply.code(202).send();
    }
    const res = await handleRpc(body);
    return res ? reply.send(res) : reply.code(202).send();
  };
  // Zustandslos: kein Server-zu-Client-Stream, keine Sitzungen
  const noStream = async (req, reply) => reply.code(authorized(req) ? 405 : 401).header('allow', 'POST').send(rpcError(null, -32000, 'Nur POST wird unterstützt'));
  const opts = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  for (const url of ['/mcp', '/mcp/:token']) {
    app.post(url, opts, post);
    app.get(url, opts, noStream);
    app.delete(url, opts, noStream);
  }
}
