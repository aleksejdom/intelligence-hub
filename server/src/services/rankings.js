// Ranking-Tracking über DataForSEO Google SERP (Standard-Queue) + eigener Sichtbarkeitswert
import { q, one, many } from '../lib/db.js';
import * as dfs from './dataforseo.js';
import { bareHost, normalizeUrl } from './crawler.js';
import { logError } from '../lib/log.js';

// Geschätzte Klickrate je Position (Branchen-Durchschnittswerte, nur zur Gewichtung)
export const CTR = [0, 0.28, 0.15, 0.10, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018];
export const ctr = pos => (!pos ? 0 : pos <= 10 ? CTR[pos] : pos <= 20 ? 0.01 - (pos - 11) * 0.0005 : pos <= 30 ? 0.003 : 0);

export const VISIBILITY_FORMULA = 'IH-Sichtbarkeit = Σ (geschätztes Suchvolumen × erwartete Klickrate der Position) ÷ 100 über alle getrackten Keywords. Eigener projektbezogener Index, nicht vergleichbar mit dem Sistrix-Sichtbarkeitsindex. Keywords ohne Volumen werden mit 10 gewichtet.';

export async function queueRankChecks(siteId, { keywordIds = null } = {}) {
  const site = await one('SELECT * FROM sites WHERE id=$1', [siteId]);
  if (!site) throw new Error('Website nicht gefunden');
  let kws = await many('SELECT * FROM keywords WHERE site_id=$1 AND tracked ORDER BY created_at', [siteId]);
  if (keywordIds) kws = kws.filter(k => keywordIds.includes(k.id));
  // Nicht doppelt abfragen: bereits laufende Checks überspringen
  const pending = new Set((await many(`SELECT keyword_id FROM rank_checks WHERE site_id=$1 AND status='queued'`, [siteId])).map(r => r.keyword_id));
  kws = kws.filter(k => !pending.has(k.id));
  if (!kws.length) return { queued: 0, estimate: 0 };
  const depth = site.rank_depth || 20;
  const results = [];
  for (let i = 0; i < kws.length; i += 100) {
    const batch = kws.slice(i, i + 100);
    const loc = site.location_name?.includes(',') ? { location_name: site.location_name } : { location_code: site.location_code };
    const body = batch.map(k => ({ keyword: k.keyword, ...loc, language_code: site.language_code, device: site.device, depth, tag: k.id }));
    const est = dfs.estimate('serp', { depth, count: batch.length });
    const { data, test } = await dfs.paid({
      path: 'serp/google/organic/task_post', body, siteId, feature: 'rank_tracking', est,
      testData: () => dfs.testPayload.serpTaskPost(batch.length)
    });
    for (let j = 0; j < batch.length; j++) {
      const t = data.tasks?.[j];
      const ok = t && (t.status_code === 20100 || t.status_code === 20000);
      const r = await one(`INSERT INTO rank_checks(site_id, keyword_id, provider_task_id, status, device, location_code, depth, is_test, error)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [siteId, batch[j].id, t?.id || null, ok ? 'queued' : 'error', site.device, site.location_code, depth, test, ok ? null : (t?.status_message || 'Task nicht angelegt')]);
      results.push(r.id);
    }
  }
  return { queued: results.length, estimate: dfs.estimate('serp', { depth, count: kws.length }) };
}

export async function collectRankChecks() {
  const pending = await many(`SELECT rc.*, k.keyword, s.url AS site_url FROM rank_checks rc JOIN keywords k ON k.id=rc.keyword_id JOIN sites s ON s.id=rc.site_id
    WHERE rc.status='queued' ORDER BY rc.created_at LIMIT 200`);
  let collected = 0;
  const touchedSites = new Set();
  for (const c of pending) {
    try {
      let items;
      if (c.is_test) {
        items = dfs.testPayload.serpResult(c.keyword, bareHost(new URL(c.site_url).hostname), c.depth || 20).items;
      } else {
        // task_get ist kostenlos; Ergebnisse stehen i. d. R. nach wenigen Minuten bereit
        const data = await dfs.free('GET', `serp/google/organic/task_get/regular/${encodeURIComponent(c.provider_task_id)}`);
        const t = data.tasks?.[0];
        if (!t) continue;
        if (t.status_code === 40602 || t.status_code === 40601) continue; // noch in der Queue
        if (t.status_code !== 20000) {
          if (Date.now() - new Date(c.created_at).getTime() > 3 * 86400000) await q(`UPDATE rank_checks SET status='error', error=$2 WHERE id=$1`, [c.id, t.status_message]);
          continue;
        }
        items = t.result?.[0]?.items || [];
      }
      const host = bareHost(new URL(c.site_url).hostname);
      const organic = items.filter(i => i.type === 'organic');
      const own = organic.filter(i => bareHost(i.domain || '') === host || bareHost(i.domain || '').endsWith('.' + host));
      const position = own.length ? Math.min(...own.map(i => Number(i.rank_absolute))) : null;
      const best = own.find(i => Number(i.rank_absolute) === position);
      const serp = organic.slice(0, 30).map(i => ({ position: i.rank_absolute, domain: i.domain, url: i.url, title: i.title }));
      await q(`UPDATE rank_checks SET status='complete', position=$2, ranking_url=$3, ranking_urls=$4, serp=$5, completed_at=now() WHERE id=$1`,
        [c.id, position, best?.url || null, JSON.stringify([...new Set(own.map(i => normalizeUrl(i.url)))]), JSON.stringify(serp)]);
      await q(`UPDATE keywords SET last_position=$2, last_url=$3, last_checked=now() WHERE id=$1`, [c.keyword_id, position, best?.url || null]);
      collected++;
      touchedSites.add(c.site_id);
    } catch (e) {
      await logError('Ranking-Abruf fehlgeschlagen', { check: c.id, error: e.message });
    }
  }
  for (const s of touchedSites) await snapshotVisibility(s);
  const remaining = (await one(`SELECT COUNT(*)::int n FROM rank_checks WHERE status='queued'`)).n;
  return { collected, remaining };
}

export async function snapshotVisibility(siteId) {
  const kws = await many('SELECT * FROM keywords WHERE site_id=$1 AND tracked AND last_checked IS NOT NULL', [siteId]);
  const testCount = (await one(`SELECT COUNT(*)::int n FROM rank_checks WHERE site_id=$1 AND is_test AND created_at > now() - interval '8 days'`, [siteId])).n;
  let v = 0, top3 = 0, top10 = 0, top20 = 0;
  for (const k of kws) {
    v += (k.search_volume ?? 10) * ctr(k.last_position);
    if (k.last_position && k.last_position <= 3) top3++;
    if (k.last_position && k.last_position <= 10) top10++;
    if (k.last_position && k.last_position <= 20) top20++;
  }
  await q(`INSERT INTO visibility_snapshots(site_id, day, value, keywords, top3, top10, top20, is_test) VALUES ($1, current_date, $2,$3,$4,$5,$6,$7)
    ON CONFLICT (site_id, day) DO UPDATE SET value=EXCLUDED.value, keywords=EXCLUDED.keywords, top3=EXCLUDED.top3, top10=EXCLUDED.top10, top20=EXCLUDED.top20, is_test=EXCLUDED.is_test`,
  [siteId, Math.round(v) / 100, kws.length, top3, top10, top20, testCount > 0]);
}

export async function rankHistory(siteId, keywordId) {
  return many(`SELECT id, keyword_id, position, ranking_url, created_at, completed_at, is_test, status FROM rank_checks
    WHERE site_id=$1 AND ($2::uuid IS NULL OR keyword_id=$2) AND status='complete' ORDER BY created_at`, [siteId, keywordId || null]);
}
