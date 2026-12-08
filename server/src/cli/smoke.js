// Live-Smoketest im Container: node server/src/cli/smoke.js [full|persist-check|cleanup]
// Nutzt ADMIN_EMAIL / ADMIN_INITIAL_PASSWORD (nur solange das Passwort nicht geändert wurde) oder SMOKE_EMAIL / SMOKE_PASSWORD.
// Erzeugt den Kunden „Smoketest“ mit https://www.ad-d.info und nutzt für DataForSEO ausschließlich den Testmodus (keine Kosten).
const BASE = process.env.SMOKE_BASE || `http://127.0.0.1:${process.env.PORT || 3000}`;
const mode = process.argv[2] || 'full';
let cookie = '';
const results = [];
const ok = (name, cond, info = '') => { results.push({ name, ok: !!cond, info }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  – ' + info : ''}`); };

async function call(method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', 'x-ih-csrf': '1', cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const t = await r.text();
  let d; try { d = JSON.parse(t); } catch { d = t; }
  return { status: r.status, data: d };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function login() {
  const r = await call('POST', '/api/auth/login', { email: process.env.SMOKE_EMAIL || process.env.ADMIN_EMAIL, password: process.env.SMOKE_PASSWORD || process.env.ADMIN_INITIAL_PASSWORD });
  ok('Administrator-Login', r.status === 200, `HTTP ${r.status}`);
  if (r.status !== 200) process.exit(1);
}

async function full() {
  ok('Health', (await call('GET', '/health')).data.ok === true);
  ok('API ohne Login gesperrt', (await call('GET', '/api/overview')).status === 401);
  ok('Falsches Passwort abgelehnt', (await call('POST', '/api/auth/login', { email: process.env.ADMIN_EMAIL, password: 'falsch-falsch-falsch' })).status === 401);
  await login();
  ok('CSRF-Schutz', (await call('POST', '/api/clients', { name: 'x' }, { 'x-ih-csrf': '' })).status === 403);
  const c = await call('POST', '/api/clients', { name: 'Smoketest' });
  ok('Kunde anlegen', c.status === 200);
  ok('SSRF: Metadaten-IP gesperrt', (await call('POST', '/api/sites', { client_id: c.data.id, name: 'x', url: 'http://169.254.169.254/' })).status === 400);
  ok('SSRF: interner Hostname gesperrt', (await call('POST', '/api/sites', { client_id: c.data.id, name: 'x', url: 'http://zye7uncxa1atftstnsgobixp:5432/' })).status === 400);
  const s = await call('POST', '/api/sites', { client_id: c.data.id, name: 'ad-d.info', url: 'https://www.ad-d.info/', crawl_limit: 40, respect_robots: false, brand_terms: ['Aleksej Domovec', 'ad-d'] });
  ok('Website anlegen', s.status === 200, s.data.url);
  const sid = s.data.id;
  await call('POST', `/api/sites/${sid}/keywords`, { keywords: ['webdesign stuttgart', 'digital designer stuttgart', '3d visualisierung'] });
  const cr = await call('POST', `/api/sites/${sid}/crawl`);
  ok('Crawl starten', !!cr.data.crawlId);
  let crawl;
  for (let i = 0; i < 60; i++) {
    await sleep(3000);
    crawl = (await call('GET', `/api/crawls/${cr.data.crawlId}`)).data;
    if (['complete', 'error'].includes(crawl.status)) break;
  }
  ok('Website-Crawler (ohne WordPress-Plugin)', crawl.status === 'complete', `${crawl.pages_crawled} URLs, Sitemaps: ${(crawl.sitemaps || []).length}, robots.txt: ${crawl.stats?.robotsStatus}`);
  await sleep(4000);
  const seo = (await call('GET', `/api/tasks?siteId=${sid}&module=seo&status=all`)).data;
  ok('SEO-Audit erzeugt Aufgaben', Array.isArray(seo) && seo.length > 0, `${seo.length} Aufgaben`);
  const t0 = seo[0];
  ok('Aufgabe enthält alle Pflichtfelder', t0 && ['url', 'element', 'current_state', 'problem', 'recommendation', 'reasoning', 'priority', 'status'].every(k => k in t0));
  const upd = await call('PATCH', `/api/tasks/${t0.id}`, { status: 'in_progress' });
  ok('Bearbeitungsstatus ändern', upd.data.status === 'in_progress');
  const geo = (await call('GET', `/api/sites/${sid}/geo/audits`)).data;
  ok('GEO-Audit', geo.length > 0 && geo[0].score >= 0 && geo[0].score <= 100, `Score ${geo[0]?.score}, ${geo[0]?.breakdown?.criteria?.length} Kriterien`);
  const pages = (await call('GET', `/api/sites/${sid}/pages`)).data;
  ok('Seitenanalyse', pages.pages?.length > 0, `${pages.pages?.length} Seiten`);

  // DataForSEO im Testmodus (keine Kosten), danach Modus zurücksetzen
  const before = (await call('GET', '/api/settings')).data;
  await call('PATCH', '/api/settings', { dfs_mode: 'test' });
  const est = (await call('GET', `/api/sites/${sid}/estimate?action=rank_check`)).data;
  ok('Kostenschätzung vor Abfrage', est.estimate > 0, `${est.estimate} USD für ${est.units} Keywords`);
  const rc = await call('POST', `/api/sites/${sid}/rankings/check`);
  ok('Ranking-Abfrage (Testmodus)', rc.data.queued === 3);
  await sleep(6000);
  await call('POST', '/api/rankings/collect');
  const kws = (await call('GET', `/api/sites/${sid}/keywords`)).data;
  ok('Rankinghistorie', kws.some(k => k.history?.length), kws.map(k => `${k.keyword}: ${k.last_position ?? '–'}`).join(', '));
  ok('Keyword-Recherche (Testmodus)', (await call('POST', `/api/sites/${sid}/keywords/research`, { limit: 10 })).data.test === true);
  const costs = (await call('GET', '/api/costs')).data;
  ok('Budgetkontrolle: Testabfragen protokolliert, nicht berechnet', costs.recent.some(r => r.is_test) && costs.seo.reserved === 0, `Verbrauch ${costs.seo.used} von ${costs.seo.budget} USD`);
  await call('PATCH', '/api/settings', { dfs_mode: before.dfs_mode || 'live' });
  ok('DataForSEO-Modus zurückgesetzt', (await call('GET', '/api/settings')).data.dfs_mode === (before.dfs_mode || 'live'));

  // WordPress-Connector
  const key = (await call('POST', `/api/sites/${sid}/wp-key`)).data.key;
  const auth = { authorization: `Bearer ${key}` };
  ok('Connector: falscher Schlüssel abgelehnt', (await call('POST', '/api/connector/v1/test', {}, { authorization: 'Bearer ihc_aaaaaaaaaaaaaaaaaaaaaaaaaaaa' })).status === 401);
  ok('Connector: Verbindung testen', (await call('POST', '/api/connector/v1/test', { site_url: 'https://www.ad-d.info' }, auth)).data.host_match === true);
  ok('Connector: fremde Domain abgelehnt', (await call('POST', '/api/connector/v1/connect', { site_url: 'https://evil.example', wp_version: '6.8', plugin_version: '1.0.0' }, auth)).status === 400);
  ok('Connector: Verbindung herstellen', (await call('POST', '/api/connector/v1/connect', { site_url: 'https://www.ad-d.info', wp_version: '6.8', plugin_version: '1.0.0', integrations: { yoast: '23' } }, auth)).status === 200);
  const sync = await call('POST', '/api/connector/v1/sync', { final: true, all_ids: [1], items: [{ id: 1, type: 'page', url: 'https://www.ad-d.info/', title: 'Start', seo: { plugin: 'yoast', title: 'T' }, content_hash: 'a', word_count: 10 }] }, auth);
  ok('Connector: Synchronisierung', sync.data.received === 1);
  ok('Connector: Aufgaben abrufen', (await call('GET', '/api/connector/v1/tasks', null, auth)).data.tasks?.length > 0);
  await call('DELETE', `/api/sites/${sid}/wp-key`);
  ok('Connector: Schlüssel widerrufen wirkt', (await call('POST', '/api/connector/v1/test', {}, auth)).status === 401);
  ok('Plugin-ZIP abrufbar', (await fetch(BASE + '/downloads/intelligence-hub-connector.zip')).status === 200);

  // Persistenz-Marker für den Redeploy-Test
  await call('POST', '/api/clients', { name: 'Persistenztest', notes: new Date().toISOString() });
  const failed = results.filter(r => !r.ok).length;
  console.log(`\nERGEBNIS: ${results.length - failed}/${results.length} bestanden`);
  process.exit(failed ? 1 : 0);
}

async function persistCheck() {
  await login();
  const clients = (await call('GET', '/api/clients')).data;
  const p = clients.find(c => c.name === 'Persistenztest');
  const s = clients.find(c => c.name === 'Smoketest');
  ok('Daten nach Redeployment vorhanden', !!p && !!s, p ? `Marker von ${p.notes}, Smoketest-Website: ${s?.sites?.length}` : 'Marker fehlt');
  process.exit(p ? 0 : 1);
}

async function cleanup() {
  await login();
  for (const c of (await call('GET', '/api/clients')).data) if (['Persistenztest', 'Smoketest'].includes(c.name)) await call('DELETE', `/api/clients/${c.id}`);
  console.log('Testdaten entfernt');
}

({ full, 'persist-check': persistCheck, cleanup })[mode]().catch(e => { console.error(e); process.exit(1); });
