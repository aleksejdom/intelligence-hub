// Unit-Tests ohne Datenbank: SSRF-Schutz, robots.txt, Text-Hashing, Antwortanalyse
process.env.DATABASE_URL ||= 'postgres://invalid/none';
process.env.APP_SECRET ||= 'test-secret-0123456789abcdefghijklmnopqrstuvwxyz';
process.env.NODE_ENV = 'production';
import test from 'node:test';
import assert from 'node:assert/strict';
const { assertSafeUrl, isPublicIp } = await import('../src/lib/safeFetch.js');
const { parseRobots, isAllowed, simhash, hamming, normalizeUrl } = await import('../src/services/crawler.js');
const { analyzeAnswer } = await import('../src/services/geo.js');
const { encrypt, decrypt, hashPassword, verifyPassword } = await import('../src/lib/security.js');

test('SSRF: interne Ziele werden blockiert', () => {
  for (const u of ['http://127.0.0.1/', 'http://10.0.0.5/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://localhost/', 'http://db.internal/', 'ftp://example.com/', 'http://example.com:5432/', 'http://user:pw@example.com/', 'http://192.168.1.1/', 'http://coolify/'])
    assert.throws(() => assertSafeUrl(u), u);
  assert.ok(assertSafeUrl('https://www.example.com/pfad'));
  assert.equal(isPublicIp('8.8.8.8'), true);
  assert.equal(isPublicIp('172.17.0.1'), false);
  assert.equal(isPublicIp('::ffff:127.0.0.1'), false);
  assert.equal(isPublicIp('fd00::1'), false);
});

test('robots.txt-Auswertung', () => {
  const r = parseRobots('User-agent: *\nDisallow: /intern/\nAllow: /intern/ok\n\nUser-agent: GPTBot\nDisallow: /\nSitemap: https://x.de/sitemap.xml');
  assert.deepEqual(r.sitemaps, ['https://x.de/sitemap.xml']);
  assert.equal(isAllowed(r, 'Googlebot', 'https://x.de/intern/a'), false);
  assert.equal(isAllowed(r, 'Googlebot', 'https://x.de/intern/ok'), true);
  assert.equal(isAllowed(r, 'GPTBot', 'https://x.de/'), false);
  assert.equal(isAllowed(r, 'ClaudeBot', 'https://x.de/'), true);
});

test('URL-Normalisierung entfernt Tracking-Parameter', () => {
  assert.equal(normalizeUrl('/a?utm_source=x&b=1#top', 'https://X.de/'), 'https://x.de/a?b=1');
});

test('Simhash erkennt nahezu gleiche Texte', () => {
  const a = 'Die Praxis bietet moderne Zahnmedizin für Familien in Stuttgart mit kurzen Wartezeiten und freundlichem Team an jedem Werktag';
  const b = a.replace('freundlichem', 'nettem');
  assert.ok(hamming(simhash(a), simhash(b)) < hamming(simhash(a), simhash('Völlig anderer Inhalt über Autos Reifen Motoren und Getriebe in Berlin heute')));
});

test('Antwortanalyse: Marke, Wettbewerber, Zitate', () => {
  const r = analyzeAnswer('Gut ist die Praxis Muster. Alternativ konkurrent.de.\n\nQuelle: https://www.muster.de/leistung', { brandTerms: ['Praxis Muster'], siteHost: 'muster.de', competitors: ['konkurrent.de'] });
  assert.equal(r.brand_mentioned, true);
  assert.equal(r.site_cited, true);
  assert.equal(r.mentions.filter(m => m.type === 'competitor').length, 1);
});

test('Verschlüsselung & Passwort-Hashing', async () => {
  assert.equal(decrypt(encrypt('geheim')), 'geheim');
  const h = await hashPassword('EinSicheresPasswort!');
  assert.equal(await verifyPassword('EinSicheresPasswort!', h), true);
  assert.equal(await verifyPassword('falsch', h), false);
});

test('MCP: Protokoll-Grundfunktionen ohne Datenbank', async () => {
  const { handleRpc } = await import('../src/routes/mcp.js');
  const init = await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.ok(init.result.capabilities.tools);
  assert.equal((await handleRpc({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).result.protocolVersion, '2025-06-18');
  assert.equal(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const list = await handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  const names = list.result.tools.map(t => t.name);
  for (const n of ['list_sites', 'get_keywords', 'get_pages', 'get_geo', 'set_keyword_target_url', 'start_rank_check']) assert.ok(names.includes(n), n);
  for (const t of list.result.tools) { assert.equal(t.inputSchema.type, 'object'); assert.equal(typeof t.annotations.readOnlyHint, 'boolean'); }
  assert.equal((await handleRpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'gibt_es_nicht' } })).error.code, -32602);
  assert.equal((await handleRpc({ jsonrpc: '2.0', id: 5, method: 'unbekannt' })).error.code, -32601);
  assert.equal((await handleRpc({ foo: 1 })).error.code, -32600);
  // Eingabeprüfung greift vor jedem Datenbankzugriff
  const bad = await handleRpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'update_task', arguments: { task_id: 'keine-uuid' } } });
  assert.equal(bad.result.isError, true);
});
