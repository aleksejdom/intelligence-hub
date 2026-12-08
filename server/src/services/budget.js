// Zentrale Kostenkontrolle für kostenpflichtige APIs.
// Ablauf je Anfrage: estimate -> reserve (prüft Budget inkl. offener Reservierungen) -> finalize(actual) | release
import { q, one, many, tx } from '../lib/db.js';
import { getSetting } from './settings.js';
import { logWarn } from '../lib/log.js';

export const month = (d = new Date()) => d.toISOString().slice(0, 7);

export class BudgetError extends Error {
  constructor(msg, details) { super(msg); this.status = 402; this.details = details; }
}

export async function budgetFor(pool) {
  if (pool === 'geo') {
    const enabled = await getSetting('geo_paid_enabled');
    return enabled ? Number(await getSetting('geo_budget_usd')) || 0 : 0;
  }
  return Number(await getSetting('seo_budget_usd')) || 0;
}

export async function spent(pool, m = month(), client = null) {
  const exec = client ? (t, p) => client.query(t, p).then(r => r.rows[0]) : one;
  const r = await exec(`SELECT
      COALESCE(SUM(CASE WHEN status='billed' THEN COALESCE(cost_actual, cost_estimate) ELSE 0 END),0) AS billed,
      COALESCE(SUM(CASE WHEN status='reserved' THEN cost_estimate ELSE 0 END),0) AS reserved
    FROM api_usage WHERE month=$1 AND budget_pool=$2 AND is_test=false`, [m, pool]);
  return { billed: Number(r.billed), reserved: Number(r.reserved) };
}

export async function status(pool = 'seo') {
  const budget = await budgetFor(pool);
  const { billed, reserved } = await spent(pool);
  const used = billed + reserved;
  const pct = budget > 0 ? Math.round((used / budget) * 1000) / 10 : (used > 0 ? 100 : 0);
  const level = pct >= 100 ? 100 : pct >= 80 ? 80 : pct >= 50 ? 50 : 0;
  return { pool, month: month(), budget, billed: round(billed), reserved: round(reserved), used: round(used), remaining: round(Math.max(0, budget - used)), pct, level, blocked: budget <= 0 || used >= budget };
}

const round = n => Math.round(n * 10000) / 10000;

/**
 * Reserviert Budget vor einer kostenpflichtigen Abfrage. Wirft BudgetError, wenn das Budget nicht reicht.
 * Serialisiert über Advisory-Lock, damit parallele Jobs das Budget nicht gemeinsam überschreiten.
 */
export async function reserve({ pool = 'seo', siteId = null, feature, endpoint, estimate, isTest = false, note = null }) {
  if (isTest) {
    return (await one(`INSERT INTO api_usage(budget_pool, site_id, feature, endpoint, month, cost_estimate, cost_actual, status, is_test, note)
      VALUES ($1,$2,$3,$4,$5,$6,0,'billed',true,$7) RETURNING id`, [pool, siteId, feature, endpoint, month(), estimate, note || 'Testdaten – keine Kosten'])).id;
  }
  const budget = await budgetFor(pool);
  return tx(async c => {
    await c.query('SELECT pg_advisory_xact_lock(7212002)');
    const { billed, reserved } = await spent(pool, month(), c);
    if (budget <= 0) throw new BudgetError(pool === 'geo' ? 'Kostenpflichtiges GEO-Monitoring ist nicht freigegeben (Budget 0).' : 'Kein API-Budget konfiguriert.');
    if (billed + reserved + estimate > budget) {
      throw new BudgetError(`Monatsbudget erreicht: ${(billed + reserved).toFixed(4)} von ${budget} USD verbraucht/reserviert, Anfrage würde ca. ${estimate.toFixed(4)} USD kosten. Neue kostenpflichtige Abfragen sind gesperrt.`, { budget, billed, reserved, estimate });
    }
    const r = await c.query(`INSERT INTO api_usage(budget_pool, site_id, feature, endpoint, month, cost_estimate, status, note)
      VALUES ($1,$2,$3,$4,$5,$6,'reserved',$7) RETURNING id`, [pool, siteId, feature, endpoint, month(), estimate, note]);
    return r.rows[0].id;
  });
}

export async function finalize(id, actual) {
  await q(`UPDATE api_usage SET status='billed', cost_actual=$2 WHERE id=$1`, [id, actual == null ? null : Number(actual)]);
  await checkAlerts();
}

export async function release(id, note) {
  await q(`UPDATE api_usage SET status='released', cost_actual=0, note=COALESCE($2, note) WHERE id=$1`, [id, note || null]);
}

export async function recordCacheHit({ pool = 'seo', siteId, feature, endpoint }) {
  await q(`INSERT INTO api_usage(budget_pool, site_id, feature, endpoint, month, cost_estimate, cost_actual, status, note)
    VALUES ($1,$2,$3,$4,$5,0,0,'cached','Aus Cache – keine Kosten')`, [pool, siteId, feature, endpoint, month()]);
}

export async function checkAlerts() {
  for (const pool of ['seo', 'geo']) {
    const s = await status(pool);
    if (s.budget <= 0) continue;
    for (const t of [50, 80, 100]) {
      if (s.pct >= t) {
        const r = await q(`INSERT INTO budget_alerts(month,pool,threshold) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [s.month, pool, t]);
        if (r.rowCount) await logWarn(`API-Budget ${pool.toUpperCase()}: ${t} % erreicht (${s.used} von ${s.budget} USD)`, { pool, threshold: t });
      }
    }
  }
}

export async function breakdown(m = month()) {
  const bySite = await many(`SELECT u.site_id, s.name AS site_name, c.name AS client_name, u.budget_pool,
      SUM(CASE WHEN u.status='billed' THEN COALESCE(u.cost_actual,u.cost_estimate) WHEN u.status='reserved' THEN u.cost_estimate ELSE 0 END) AS cost,
      COUNT(*) FILTER (WHERE u.status IN ('billed','reserved')) AS requests,
      COUNT(*) FILTER (WHERE u.status='cached') AS cache_hits
    FROM api_usage u LEFT JOIN sites s ON s.id=u.site_id LEFT JOIN clients c ON c.id=s.client_id
    WHERE u.month=$1 AND u.is_test=false GROUP BY 1,2,3,4 ORDER BY cost DESC NULLS LAST`, [m]);
  const byFeature = await many(`SELECT feature, budget_pool,
      SUM(CASE WHEN status='billed' THEN COALESCE(cost_actual,cost_estimate) WHEN status='reserved' THEN cost_estimate ELSE 0 END) AS cost,
      COUNT(*) FILTER (WHERE status IN ('billed','reserved')) AS requests,
      COUNT(*) FILTER (WHERE status='cached') AS cache_hits
    FROM api_usage WHERE month=$1 AND is_test=false GROUP BY 1,2 ORDER BY cost DESC`, [m]);
  const history = await many(`SELECT month, budget_pool, SUM(COALESCE(cost_actual,cost_estimate)) FILTER (WHERE status='billed') AS cost
    FROM api_usage WHERE is_test=false GROUP BY 1,2 ORDER BY 1 DESC LIMIT 24`);
  const recent = await many(`SELECT u.*, s.name AS site_name FROM api_usage u LEFT JOIN sites s ON s.id=u.site_id ORDER BY u.created_at DESC LIMIT 100`);
  const alerts = await many(`SELECT * FROM budget_alerts WHERE month=$1 ORDER BY threshold`, [m]);
  return { bySite, byFeature, history, recent, alerts };
}
