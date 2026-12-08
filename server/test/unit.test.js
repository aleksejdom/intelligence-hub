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
