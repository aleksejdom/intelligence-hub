// Integrationstest Budgetkontrolle – nur mit TEST_DATABASE_URL (eigene Testdatenbank!)
import test from 'node:test';
import assert from 'node:assert/strict';
const url = process.env.TEST_DATABASE_URL;
process.env.DATABASE_URL = url || 'postgres://invalid/none';
process.env.APP_SECRET ||= 'test-secret-0123456789abcdefghijklmnopqrstuvwxyz';

test('Budget: Warnstufen und Sperre', { skip: !url }, async () => {
  const { migrate, q, pool } = await import('../src/lib/db.js');
  const { setSetting } = await import('../src/services/settings.js');
  const b = await import('../src/services/budget.js');
  await migrate();
  await q(`DELETE FROM api_usage WHERE note='budget-test'`); await q('DELETE FROM budget_alerts');
  await setSetting('seo_budget_usd', 0.01);
  const id = await b.reserve({ feature: 't', endpoint: 't', estimate: 0.004, note: 'budget-test' });
  await b.finalize(id, 0.005);
  let s = await b.status('seo');
  assert.equal(s.level, 50);
  const id2 = await b.reserve({ feature: 't', endpoint: 't', estimate: 0.004, note: 'budget-test' }); // reserviert, noch nicht abgerechnet
  s = await b.status('seo');
  assert.equal(s.level, 80);
  await assert.rejects(() => b.reserve({ feature: 't', endpoint: 't', estimate: 0.002, note: 'budget-test' }), /Monatsbudget erreicht/);
  await b.finalize(id2, 0.005);
  s = await b.status('seo');
  assert.equal(s.blocked, true);
  const alerts = (await q('SELECT threshold FROM budget_alerts ORDER BY threshold')).rows.map(r => r.threshold);
  assert.deepEqual(alerts, [50, 80, 100]);
  await q(`DELETE FROM api_usage WHERE note='budget-test'`); await setSetting('seo_budget_usd', 10);
  await pool.end();
});
