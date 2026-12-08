import { q, one, many, pool } from '../lib/db.js';
import { registerHandler, enqueue } from './queue.js';
import { runCrawl } from '../services/crawler.js';
import { runSeoAudit } from '../services/audit.js';
import { runGeoAudit } from '../services/geo.js';
import { queueRankChecks, collectRankChecks } from '../services/rankings.js';
import { collectVolume } from '../services/keywords.js';
import { PROVIDERS, runProvider } from '../services/geoProviders.js';
import { getSetting } from '../services/settings.js';
import { logError, logInfo } from '../lib/log.js';

registerHandler('crawl', async ({ crawlId, siteId }) => {
  const r = await runCrawl(crawlId);
  const seo = await runSeoAudit(siteId);
  const geo = await runGeoAudit(siteId);
  return { ...r, seoTasks: seo.upserted, geoScore: geo.score };
});
registerHandler('seo_audit', ({ siteId }) => runSeoAudit(siteId));
registerHandler('geo_audit', async ({ siteId }) => ({ score: (await runGeoAudit(siteId)).score }));
registerHandler('rank_queue', ({ siteId }) => queueRankChecks(siteId));
registerHandler('rank_collect', async () => {
  const r = await collectRankChecks();
  if (r.remaining > 0) await enqueue('rank_collect', {}, { delaySec: 180, dedupeKey: 'rank_collect' });
  return r;
});
registerHandler('collect_volume', async p => {
  const r = await collectVolume(p);
  if (!r.ready && p.attempt < 24) await enqueue('collect_volume', { ...p, attempt: p.attempt + 1 }, { delaySec: 300 });
  return r;
});
registerHandler('collect_ai_overview', async p => {
  const r = await PROVIDERS.google_ai_overview.collect(p);
  if (!r.ready && p.attempt < 24) await enqueue('collect_ai_overview', { ...p, attempt: p.attempt + 1 }, { delaySec: 300 });
  return { ready: r.ready };
});
registerHandler('geo_run', async ({ providerId, promptId }) => {
  const r = await runProvider(providerId, promptId);
  return { id: r?.id, queued: r?.queued };
});

// ---------------- Scheduler ----------------
let lastMaintenance = 0;
export function startScheduler() {
  const tick = async () => {
    try {
      // nur eine Instanz plant (Advisory-Lock auf Session-Ebene, kurz gehalten)
      const client = await pool.connect();
      const lock = (await client.query('SELECT pg_try_advisory_lock(7212003) AS ok')).rows[0];
      if (!lock.ok) { client.release(); return; }
      try {
        // Hängende Jobs zurücksetzen
        await q(`UPDATE jobs SET status='queued', locked_at=NULL, last_error='Zeitüberschreitung – neu eingeplant' WHERE status='running' AND locked_at < now() - interval '45 minutes'`);
        // Offene Rankings abholen
        const pending = await one(`SELECT COUNT(*)::int n FROM rank_checks WHERE status='queued'`);
        if (pending.n) await enqueue('rank_collect', {}, { dedupeKey: 'rank_collect' });
        // Wöchentliches Ranking-Tracking
        const weekday = Number(await getSetting('rank_weekday'));
        const hour = Number(await getSetting('rank_hour_utc'));
        const now = new Date();
        if (now.getUTCDay() === weekday && now.getUTCHours() >= hour) {
          const due = await many(`SELECT s.id FROM sites s WHERE s.rank_frequency='weekly'
            AND EXISTS (SELECT 1 FROM keywords k WHERE k.site_id=s.id AND k.tracked)
            AND NOT EXISTS (SELECT 1 FROM rank_checks rc WHERE rc.site_id=s.id AND rc.created_at > now() - interval '6 days')`);
          for (const s of due) await enqueue('rank_queue', { siteId: s.id }, { dedupeKey: 'rank_queue:' + s.id });
          if (due.length) await logInfo(`Wöchentliches Ranking-Tracking für ${due.length} Website(s) eingeplant`);
        }
        // Wartung 1× pro Stunde
        if (Date.now() - lastMaintenance > 3600_000) {
          lastMaintenance = Date.now();
          await q(`DELETE FROM sessions WHERE expires_at < now()`);
          await q(`DELETE FROM api_cache WHERE expires_at < now()`);
          await q(`DELETE FROM app_log WHERE created_at < now() - interval '90 days'`);
          await q(`DELETE FROM jobs WHERE status IN ('done','error') AND created_at < now() - interval '30 days'`);
          // Reservierungen, die nie abgerechnet wurden (Absturz), nach 1 Tag freigeben
          await q(`UPDATE api_usage SET status='released', note='Automatisch freigegeben (nicht abgeschlossen)' WHERE status='reserved' AND created_at < now() - interval '1 day'`);
        }
      } finally {
        await client.query('SELECT pg_advisory_unlock(7212003)').catch(() => {});
        client.release();
      }
    } catch (e) {
      await logError('Scheduler-Fehler', { error: e.message });
    }
  };
  setInterval(tick, 60_000).unref();
  setTimeout(tick, 5000).unref();
}
