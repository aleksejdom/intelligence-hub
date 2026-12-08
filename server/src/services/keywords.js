// Keyword-Recherche, Suchvolumen, Wettbewerber & Keyword-Gaps (DataForSEO Labs / Keywords Data)
import { q, one, many } from '../lib/db.js';
import * as dfs from './dataforseo.js';
import { bareHost } from './crawler.js';
import { getSetting } from './settings.js';
import { enqueue } from '../jobs/queue.js';

async function siteOf(id) {
  const s = await one('SELECT * FROM sites WHERE id=$1', [id]);
  if (!s) throw Object.assign(new Error('Website nicht gefunden'), { status: 404 });
  return s;
}

export async function researchRankedKeywords(siteId, limit = 100) {
  const s = await siteOf(siteId);
  const host = bareHost(new URL(s.url).hostname);
  const body = [{ target: host, location_code: s.location_code, language_code: s.language_code, limit, item_types: ['organic'], order_by: ['keyword_data.keyword_info.search_volume,desc'] }];
  const { data, test, cached } = await dfs.paid({
    path: 'dataforseo_labs/google/ranked_keywords/live', body, siteId, feature: 'keyword_research',
    est: dfs.estimate('labs', { limit }), cacheDays: Number(await getSetting('cache_days_labs')) || 7,
    testData: () => ({ tasks: [{ result: [{ items: dfs.testPayload.rankedKeywords(host, limit).map(k => ({ keyword_data: { keyword: k.keyword, keyword_info: { search_volume: k.search_volume } }, ranked_serp_element: { serp_item: { rank_absolute: k.position, url: k.url, etv: k.etv } } })) }] }] })
  });
  const items = data.tasks?.[0]?.result?.[0]?.items || [];
  let added = 0;
  for (const it of items) {
    const kw = it.keyword_data?.keyword;
    if (!kw) continue;
    const se = it.ranked_serp_element?.serp_item || {};
    const r = await q(`INSERT INTO keywords(site_id, keyword, source, tracked, search_volume, volume_source, volume_updated, labs_position, labs_url, etv)
      VALUES ($1,$2,$3,false,$4,$5,now(),$6,$7,$8)
      ON CONFLICT (site_id, keyword) DO UPDATE SET labs_position=EXCLUDED.labs_position, labs_url=EXCLUDED.labs_url, etv=EXCLUDED.etv,
        search_volume=COALESCE(EXCLUDED.search_volume, keywords.search_volume), volume_source=COALESCE(EXCLUDED.volume_source, keywords.volume_source), volume_updated=now()`,
    [siteId, kw.slice(0, 180), test ? 'test' : 'dataforseo_ranked', it.keyword_data?.keyword_info?.search_volume ?? null, test ? 'test' : 'dataforseo', se.rank_absolute ?? null, se.url ?? null, se.etv ?? null]);
    added += r.rowCount;
  }
  return { found: items.length, upserted: added, test, cached };
}

// Suchvolumen über Keywords Data (Standard-Queue: task_post -> Job holt Ergebnis ab)
export async function requestSearchVolume(siteId, { force = false } = {}) {
  const s = await siteOf(siteId);
  const days = Number(await getSetting('cache_days_volume')) || 30;
  const kws = await many(`SELECT * FROM keywords WHERE site_id=$1 AND (${force ? 'true' : `search_volume IS NULL OR volume_updated < now() - ($2 || ' days')::interval`})`, force ? [siteId] : [siteId, String(days)]);
  if (!kws.length) return { requested: 0, reused: 0 };
  // Cache: gleiches Keyword + Standort + Sprache aus anderem Projekt wiederverwenden
  let reused = 0;
  const need = [];
  for (const k of kws) {
    const other = await one(`SELECT k.search_volume, k.cpc, k.competition, k.volume_source FROM keywords k JOIN sites s ON s.id=k.site_id
      WHERE lower(k.keyword)=lower($1) AND s.location_code=$2 AND s.language_code=$3 AND k.search_volume IS NOT NULL AND k.volume_source='dataforseo'
      AND k.volume_updated > now() - ($4 || ' days')::interval AND k.id<>$5 LIMIT 1`, [k.keyword, s.location_code, s.language_code, String(days), k.id]);
    if (other && !force) { await q('UPDATE keywords SET search_volume=$2, cpc=$3, competition=$4, volume_source=$5, volume_updated=now() WHERE id=$1', [k.id, other.search_volume, other.cpc, other.competition, other.volume_source]); reused++; }
    else need.push(k);
  }
  if (!need.length) return { requested: 0, reused };
  const words = need.map(k => k.keyword).slice(0, 1000);
  const body = [{ keywords: words, location_code: s.location_code, language_code: s.language_code, tag: siteId }];
  const { data, test } = await dfs.paid({
    path: 'keywords_data/google_ads/search_volume/task_post', body, siteId, feature: 'search_volume', est: dfs.estimate('search_volume', { count: words.length }),
    testData: () => ({ tasks: [{ id: 'test-sv', status_code: 20100 }] })
  });
  if (test) {
    await applyVolumes(siteId, dfs.testPayload.searchVolume(words), 'test');
    return { requested: words.length, reused, test: true };
  }
  const taskId = data.tasks?.[0]?.id;
  await enqueue('collect_volume', { siteId, taskId, attempt: 0 }, { delaySec: 120 });
  return { requested: words.length, reused, taskId };
}

export async function applyVolumes(siteId, rows, source = 'dataforseo') {
  for (const r of rows) {
    await q(`UPDATE keywords SET search_volume=$3, cpc=$4, competition=$5, volume_source=$6, volume_updated=now() WHERE site_id=$1 AND lower(keyword)=lower($2)`,
      [siteId, r.keyword, r.search_volume ?? 0, r.cpc ?? null, typeof r.competition === 'number' ? r.competition : (r.competition_index != null ? r.competition_index / 100 : null), source]);
  }
}

export async function collectVolume({ siteId, taskId }) {
  const data = await dfs.free('GET', `keywords_data/google_ads/search_volume/task_get/${encodeURIComponent(taskId)}`);
  const t = data.tasks?.[0];
  if (!t || t.status_code === 40602 || t.status_code === 40601 || !t.result) return { ready: false };
  await applyVolumes(siteId, t.result, 'dataforseo');
  return { ready: true, count: t.result.length };
}

export async function findCompetitors(siteId, limit = 20) {
  const s = await siteOf(siteId);
  const host = bareHost(new URL(s.url).hostname);
  const body = [{ target: host, location_code: s.location_code, language_code: s.language_code, limit, exclude_top_domains: true }];
  const { data, test, cached } = await dfs.paid({
    path: 'dataforseo_labs/google/competitors_domain/live', body, siteId, feature: 'competitor_research', est: dfs.estimate('labs', { limit }),
    cacheDays: Number(await getSetting('cache_days_labs')) || 7,
    testData: () => ({ tasks: [{ result: [{ items: dfs.testPayload.competitors(host).map(c => ({ domain: c.domain, avg_position: c.avg_position, intersections: c.intersections, full_domain_metrics: { organic: { etv: c.etv } } })) }] }] })
  });
  const items = (data.tasks?.[0]?.result?.[0]?.items || []).filter(i => bareHost(i.domain) !== host);
  for (const i of items) {
    await q(`INSERT INTO competitors(site_id, domain, source, metrics) VALUES ($1,$2,$3,$4)
      ON CONFLICT (site_id, domain) DO UPDATE SET metrics=EXCLUDED.metrics`,
    [siteId, bareHost(i.domain), test ? 'test' : 'dataforseo', JSON.stringify({ avg_position: i.avg_position, intersections: i.intersections, etv: i.full_domain_metrics?.organic?.etv ?? null, is_test: test })]);
  }
  return { found: items.length, test, cached };
}

export async function keywordGap(siteId, competitorDomain, limit = 100) {
  const s = await siteOf(siteId);
  const host = bareHost(new URL(s.url).hostname);
  const comp = bareHost(competitorDomain);
  const body = [{ target1: comp, target2: host, intersections: false, location_code: s.location_code, language_code: s.language_code, limit, item_types: ['organic'], order_by: ['keyword_data.keyword_info.search_volume,desc'] }];
  const { data, test, cached } = await dfs.paid({
    path: 'dataforseo_labs/google/domain_intersection/live', body, siteId, feature: 'keyword_gap', est: dfs.estimate('labs', { limit }),
    cacheDays: Number(await getSetting('cache_days_labs')) || 7,
    testData: () => ({ tasks: [{ result: [{ items: dfs.testPayload.gap(comp).map(g => ({ keyword_data: { keyword: g.keyword, keyword_info: { search_volume: g.search_volume } }, first_domain_serp_element: { rank_absolute: g.competitor_position, url: g.competitor_url }, second_domain_serp_element: null })) }] }] })
  });
  const own = new Set((await many('SELECT lower(keyword) k FROM keywords WHERE site_id=$1', [siteId])).map(r => r.k));
  const rows = (data.tasks?.[0]?.result?.[0]?.items || []).map(i => ({
    keyword: i.keyword_data?.keyword, search_volume: i.keyword_data?.keyword_info?.search_volume ?? null,
    competitor_position: i.first_domain_serp_element?.rank_absolute ?? null, competitor_url: i.first_domain_serp_element?.url ?? null,
    own_position: i.second_domain_serp_element?.rank_absolute ?? null, in_project: own.has((i.keyword_data?.keyword || '').toLowerCase())
  })).filter(r => r.keyword);
  return { competitor: comp, rows, test, cached };
}

// Wettbewerbervergleich auf Keyword-Ebene aus vorhandenen SERP-Daten (ohne Zusatzkosten)
export async function competitorMatrix(siteId) {
  const comps = (await many('SELECT domain FROM competitors WHERE site_id=$1 ORDER BY created_at', [siteId])).map(c => c.domain);
  const rows = await many(`SELECT DISTINCT ON (k.id) k.id, k.keyword, k.search_volume, k.last_position, rc.serp, rc.is_test, rc.created_at
    FROM keywords k LEFT JOIN rank_checks rc ON rc.keyword_id=k.id AND rc.status='complete'
    WHERE k.site_id=$1 AND k.tracked ORDER BY k.id, rc.created_at DESC`, [siteId]);
  return {
    competitors: comps,
    rows: rows.map(r => {
      const pos = {};
      for (const d of comps) {
        const hit = (r.serp || []).filter(i => bareHost(i.domain || '') === d).map(i => i.position);
        pos[d] = hit.length ? Math.min(...hit) : null;
      }
      return { keyword_id: r.id, keyword: r.keyword, search_volume: r.search_volume, own: r.last_position, competitors: pos, checked_at: r.created_at, is_test: r.is_test };
    })
  };
}
