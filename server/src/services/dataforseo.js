// DataForSEO-Client mit Budget-Reservierung, Caching und klar gekennzeichnetem Testmodus.
// Bevorzugt die asynchrone Standard-Queue (task_post/task_get). DataForSEO Labs bietet nur Live-Endpunkte.
import crypto from 'node:crypto';
import { q, one } from '../lib/db.js';
import { getDfsCredentials, getSetting } from './settings.js';
import * as budget from './budget.js';
import { logError } from '../lib/log.js';

// Kostenschätzungen in USD (konservativ; die tatsächlichen Kosten liefert DataForSEO im Feld "cost").
// Quelle: öffentliche DataForSEO-Preisliste, Stand 2025/26 – bei Preisänderungen hier anpassen.
export const PRICING = {
  serp_standard_per_10: 0.0006,            // Google Organic, Standard-Queue, je 10 Ergebnisse
  serp_advanced_per_10: 0.0012,            // Advanced (für AI Overviews), Standard-Queue
  search_volume_task: 0.05,                // Keywords Data Google Ads, je Task (bis 1000 Keywords)
  labs_base: 0.01,                         // DataForSEO Labs (Live) je Task
  labs_per_item: 0.0001,                   // DataForSEO Labs je zurückgegebenem Datensatz
  llm_response: 0.02                       // AI Optimization LLM-Responses (inkl. Token), grob geschätzt
};

export function estimate(kind, opts = {}) {
  switch (kind) {
    case 'serp': return Math.ceil((opts.depth || 20) / 10) * PRICING.serp_standard_per_10 * (opts.count || 1);
    case 'serp_advanced': return Math.ceil((opts.depth || 10) / 10) * PRICING.serp_advanced_per_10 * (opts.count || 1);
    case 'search_volume': return Math.ceil((opts.count || 1) / 1000) * PRICING.search_volume_task;
    case 'labs': return PRICING.labs_base + PRICING.labs_per_item * (opts.limit || 100);
    case 'llm': return PRICING.llm_response * (opts.count || 1);
    default: return 0.01;
  }
}

export async function mode() {
  const m = await getSetting('dfs_mode');
  if (m === 'test') return 'test';
  const creds = await getDfsCredentials();
  if (!creds) return 'unconfigured';
  return m === 'sandbox' ? 'sandbox' : 'live';
}

// 424 = Fehler der externen Datenquelle; Meldung wird der Oberfläche angezeigt (nicht als „Interner Fehler“ maskiert)
export class DfsError extends Error { constructor(m, status = 424) { super(m); this.status = status; } }

async function raw(method, path, body) {
  const creds = await getDfsCredentials();
  if (!creds) throw new DfsError('DataForSEO-Zugangsdaten fehlen. Bitte unter Einstellungen oder in Coolify hinterlegen.', 400);
  const host = (await getSetting('dfs_mode')) === 'sandbox' ? 'https://sandbox.dataforseo.com' : 'https://api.dataforseo.com';
  const res = await fetch(`${host}/v3/${path}`, {
    method,
    headers: { authorization: 'Basic ' + Buffer.from(`${creds.login}:${creds.password}`).toString('base64'), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60000)
  });
  let data;
  try { data = await res.json(); } catch { throw new DfsError(`DataForSEO HTTP ${res.status}: ungültige Antwort`); }
  if (!res.ok || data.status_code !== 20000) throw new DfsError(`DataForSEO: ${data.status_message || 'HTTP ' + res.status}`);
  return data;
}

const cacheKey = (path, body) => crypto.createHash('sha256').update(path + JSON.stringify(body || null)).digest('hex');

/**
 * Kostenpflichtige Anfrage mit Budget & Cache.
 * @returns {Promise<{data:any, cached:boolean, test:boolean}>}
 */
export async function paid({ method = 'POST', path, body, pool = 'seo', siteId = null, feature, est, cacheDays = 0, testData }) {
  const m = await mode();
  if (m === 'test') {
    if (!testData) throw new DfsError('Für diese Funktion gibt es keine Testdaten', 400);
    await budget.reserve({ pool, siteId, feature, endpoint: path, estimate: est, isTest: true });
    return { data: testData(), cached: false, test: true };
  }
  if (m === 'unconfigured') throw new DfsError('DataForSEO ist nicht konfiguriert. Zugangsdaten unter Einstellungen hinterlegen oder Testmodus aktivieren.', 400);
  const key = cacheKey(path, body);
  if (cacheDays > 0) {
    const hit = await one('SELECT response FROM api_cache WHERE key=$1 AND expires_at > now()', [key]);
    if (hit) {
      await budget.recordCacheHit({ pool, siteId, feature, endpoint: path });
      return { data: hit.response, cached: true, test: false };
    }
  }
  const usageId = await budget.reserve({ pool, siteId, feature, endpoint: path, estimate: est });
  let data;
  try {
    data = await raw(method, path, body);
  } catch (e) {
    await budget.release(usageId, 'Fehlgeschlagen: ' + e.message.slice(0, 200));
    await logError('DataForSEO-Fehler', { path, feature, error: e.message });
    throw e;
  }
  const task = data.tasks?.[0];
  if (task && task.status_code && task.status_code >= 40000) {
    await budget.finalize(usageId, Number(data.cost || 0));
    throw new DfsError(`DataForSEO: ${task.status_message}`);
  }
  await budget.finalize(usageId, Number(data.cost ?? est));
  if (cacheDays > 0) {
    await q(`INSERT INTO api_cache(key, endpoint, response, expires_at) VALUES ($1,$2,$3, now() + ($4 || ' days')::interval)
      ON CONFLICT (key) DO UPDATE SET response=EXCLUDED.response, created_at=now(), expires_at=EXCLUDED.expires_at`, [key, path, data, String(cacheDays)]);
  }
  return { data, cached: false, test: false };
}

// Kostenlose Abrufe (task_get / tasks_ready) – kein Budget nötig
export async function free(method, path) {
  return raw(method, path);
}

// ------- Deterministische Testdaten (klar markiert, niemals als echte Messung darstellen) -------
export function seeded(str) {
  let h = crypto.createHash('md5').update(str).digest().readUInt32LE(0);
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

export const testPayload = {
  serpTaskPost: (n) => ({ cost: 0, tasks: Array.from({ length: n }, (_, i) => ({ id: 'test-' + crypto.randomUUID(), status_code: 20100, status_message: 'Task Created (TEST)' })) }),
  serpResult(keyword, host, depth) {
    const rnd = seeded(keyword + host);
    const ownPos = rnd() < 0.75 ? 1 + Math.floor(rnd() * Math.min(depth, 30)) : null;
    const items = [];
    for (let p = 1; p <= depth; p++) {
      if (p === ownPos) items.push({ type: 'organic', rank_absolute: p, domain: host, url: `https://${host}/${keyword.split(' ')[0].toLowerCase()}/`, title: `${keyword} – ${host} (TEST)` });
      else items.push({ type: 'organic', rank_absolute: p, domain: `beispiel-${p}.test`, url: `https://beispiel-${p}.test/`, title: `Testergebnis ${p}` });
    }
    return { items };
  },
  searchVolume(keywords) {
    return keywords.map(k => { const r = seeded('sv' + k); return { keyword: k, search_volume: Math.round(10 + r() * 2400), cpc: Math.round(r() * 300) / 100, competition: Math.round(r() * 100) / 100 }; });
  },
  rankedKeywords(host, limit) {
    const base = ['arzt', 'praxis', 'termin', 'öffnungszeiten', 'behandlung', 'kosten', 'erfahrungen', 'in der nähe', 'notdienst', 'beratung', 'leistungen', 'team'];
    const r = seeded('rk' + host);
    return base.slice(0, Math.min(limit, base.length)).map((w, i) => ({
      keyword: `${w} ${host.split('.')[0]}`, search_volume: Math.round(20 + r() * 900), position: 1 + Math.floor(r() * 40),
      url: `https://${host}/${i ? w.replace(/\s/g, '-') : ''}`, etv: Math.round(r() * 200) / 10
    }));
  },
  competitors(host) {
    const r = seeded('cp' + host);
    return [1, 2, 3, 4, 5].map(i => ({ domain: `wettbewerber-${i}.test`, intersections: Math.round(5 + r() * 60), avg_position: Math.round((3 + r() * 20) * 10) / 10, etv: Math.round(r() * 3000) }));
  },
  gap(comp) {
    const r = seeded('gap' + comp);
    return ['online termin', 'kosten behandlung', 'erfahrungen praxis', 'beste praxis', 'sprechstunde samstag', 'privatpraxis'].map(k => ({ keyword: k, search_volume: Math.round(30 + r() * 700), competitor_position: 1 + Math.floor(r() * 15), competitor_url: `https://${comp}/${k.replace(/\s/g, '-')}` }));
  }
};
