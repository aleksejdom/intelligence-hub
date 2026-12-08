// Website-Crawler: robots.txt, Sitemaps, BFS über interne Links, Seitenanalyse.
import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { q, one } from '../lib/db.js';
import { safeFetch } from '../lib/safeFetch.js';
import { config } from '../lib/config.js';
import { analyzeGeoPage } from './geoSignals.js';
import { logError } from '../lib/log.js';

const SKIP_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|rar|gz|mp4|mp3|mov|avi|webm|woff2?|ttf|eot|css|js|json|xml|txt|docx?|xlsx?|pptx?)$/i;
const TRACKING = /^(utm_|gclid|fbclid|msclkid|mc_|_ga|ref$)/i;
export const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'CCBot', 'Bingbot'];

export const bareHost = h => h.toLowerCase().replace(/^www\./, '');

export function normalizeUrl(href, base) {
  let u;
  try { u = new URL(href, base); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
  return u.toString();
}

// ---------------- robots.txt ----------------
export function parseRobots(txt) {
  const groups = [];
  let cur = null;
  const sitemaps = [];
  for (const rawLine of (txt || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'sitemap') { sitemaps.push(val); continue; }
    if (key === 'user-agent') {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && cur) {
      cur.rules.push({ allow: key === 'allow', path: val });
    }
  }
  return { groups, sitemaps };
}

function groupFor(robots, agent) {
  const a = agent.toLowerCase();
  return robots.groups.find(g => g.agents.some(x => x !== '*' && a.includes(x))) || robots.groups.find(g => g.agents.includes('*')) || null;
}

function ruleMatches(path, rule) {
  if (!rule.path) return false;
  const re = '^' + rule.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$');
  return new RegExp(re).test(path);
}

export function isAllowed(robots, agent, urlStr) {
  if (!robots) return true;
  const g = groupFor(robots, agent);
  if (!g) return true;
  const u = new URL(urlStr);
  const path = u.pathname + u.search;
  let best = null;
  for (const r of g.rules) {
    if (r.path === '' && !r.allow) continue; // "Disallow:" leer = alles erlaubt
    if (ruleMatches(path, r) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}

// ---------------- Sitemaps ----------------
async function collectSitemaps(origin, robotsSitemaps) {
  const queue = [...new Set([...robotsSitemaps, `${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`, `${origin}/wp-sitemap.xml`])];
  const seen = new Set();
  const urls = new Set();
  const found = [];
  while (queue.length && seen.size < 30 && urls.size < 10000) {
    const sm = queue.shift();
    if (seen.has(sm)) continue;
    seen.add(sm);
    try {
      const r = await safeFetch(sm, { accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5', maxBytes: 10_000_000 });
      if (r.status !== 200 || !/<(urlset|sitemapindex)/i.test(r.body)) continue;
      found.push({ url: sm, status: r.status });
      const $ = cheerio.load(r.body, { xmlMode: true });
      $('sitemap > loc').each((_, el) => queue.push($(el).text().trim()));
      $('url > loc').each((_, el) => urls.add($(el).text().trim()));
    } catch { /* Sitemap nicht erreichbar */ }
  }
  return { sitemaps: found, urls: [...urls] };
}

// ---------------- Textanalyse ----------------
export function simhash(text) {
  const words = text.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  const v = new Array(64).fill(0);
  for (let i = 0; i + 2 < words.length; i++) {
    const h = crypto.createHash('md5').update(words.slice(i, i + 3).join(' ')).digest();
    const big = h.readBigUInt64LE(0);
    for (let b = 0; b < 64; b++) v[b] += (big >> BigInt(b)) & 1n ? 1 : -1;
  }
  let out = 0n;
  for (let b = 0; b < 64; b++) if (v[b] > 0) out |= 1n << BigInt(b);
  return out.toString(16).padStart(16, '0');
}

export function hamming(a, b) {
  let x = BigInt('0x' + a) ^ BigInt('0x' + b), c = 0;
  while (x) { c += Number(x & 1n); x >>= 1n; }
  return c;
}

const clean = s => (s || '').replace(/\s+/g, ' ').trim();

export function analyzeHtml(html, pageUrl, siteHost) {
  const $ = cheerio.load(html);
  const title = clean($('head > title').first().text() || $('title').first().text());
  const metaDescription = clean($('meta[name="description" i]').attr('content'));
  const metaRobots = clean($('meta[name="robots" i]').attr('content') || '') + ($('meta[name="googlebot" i]').attr('content') ? ', ' + $('meta[name="googlebot" i]').attr('content') : '');
  const canonicalRaw = $('link[rel="canonical" i]').attr('href');
  const canonical = canonicalRaw ? normalizeUrl(canonicalRaw, pageUrl) : null;
  const canonicalCount = $('link[rel="canonical" i]').length;
  const lang = $('html').attr('lang') || null;
  const hasViewport = $('meta[name="viewport" i]').length > 0;
  const headings = [];
  $('h1,h2,h3,h4,h5,h6').each((_, el) => headings.push({ level: Number(el.tagName[1]), text: clean($(el).text()).slice(0, 300) }));
  const h1 = headings.filter(h => h.level === 1).map(h => h.text);

  // Strukturierte Daten
  const sd = [];
  $('script[type="application/ld+json" i]').each((_, el) => {
    const txt = $(el).contents().text();
    try {
      const data = JSON.parse(txt);
      const items = [];
      const walk = o => {
        if (Array.isArray(o)) return o.forEach(walk);
        if (o && typeof o === 'object') {
          if (o['@type']) items.push(o);
          if (o['@graph']) walk(o['@graph']);
        }
      };
      walk(data);
      for (const it of items) sd.push({ format: 'json-ld', type: [].concat(it['@type']).join(','), valid: true, keys: Object.keys(it).slice(0, 30), data: JSON.stringify(it).length < 4000 ? it : undefined });
    } catch (e) {
      sd.push({ format: 'json-ld', type: null, valid: false, error: e.message.slice(0, 120) });
    }
  });
  $('[itemtype]').each((_, el) => sd.push({ format: 'microdata', type: ($(el).attr('itemtype') || '').split('/').pop(), valid: true }));
  const schemaTypes = [...new Set(sd.filter(s => s.type).flatMap(s => s.type.split(',')))];

  // Links
  const links = [];
  let internal = 0, external = 0;
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) return;
    const abs = normalizeUrl(href, pageUrl);
    if (!abs) return;
    const isInternal = bareHost(new URL(abs).hostname) === siteHost;
    isInternal ? internal++ : external++;
    if (links.length < 400) links.push({ href: abs, text: clean($(el).text()).slice(0, 120) || clean($(el).attr('aria-label') || $(el).find('img').attr('alt') || ''), internal: isInternal, nofollow: /nofollow/i.test($(el).attr('rel') || '') });
  });

  // Bilder
  const imgs = $('img');
  const noAlt = [];
  imgs.each((_, el) => {
    // alt="" ist für dekorative Bilder korrekt – nur komplett fehlende alt-Attribute melden
    const alt = $(el).attr('alt');
    if (alt === undefined && $(el).attr('role') !== 'presentation' && $(el).attr('aria-hidden') !== 'true' && noAlt.length < 50) {
      noAlt.push(normalizeUrl($(el).attr('src') || $(el).attr('data-src') || '', pageUrl) || '(ohne src)');
    }
  });

  // Text für Wortzahl/Duplikate (ohne Navigation/Script/Style)
  const $c = cheerio.load(html);
  $c('script,style,noscript,svg,template,iframe').remove();
  const mainText = clean(($c('main').length ? $c('main') : $c('body')).text());
  const fullText = clean($c('body').text());
  const wordCount = mainText ? mainText.split(' ').length : 0;
  const textHash = crypto.createHash('sha1').update(mainText.toLowerCase()).digest('hex');

  const geo = analyzeGeoPage($, { mainText, fullText, headings, schemaTypes, sd, links, siteHost });

  return {
    title, metaDescription, metaRobots, canonical, canonicalCount, lang, hasViewport, headings, h1, sd, schemaTypes,
    links, internal, external, imagesTotal: imgs.length, noAlt, wordCount, textHash,
    simhash: wordCount > 50 ? simhash(mainText) : null, geo, mainText
  };
}

// ---------------- Crawl ----------------
export async function runCrawl(crawlId) {
  const crawl = await one('SELECT c.*, s.url AS site_url, s.crawl_limit, s.respect_robots FROM crawls c JOIN sites s ON s.id=c.site_id WHERE c.id=$1', [crawlId]);
  if (!crawl) throw new Error('Crawl nicht gefunden');
  await q(`UPDATE crawls SET status='running', started_at=now() WHERE id=$1`, [crawlId]);
  const start = new URL(crawl.site_url);
  const origin = start.origin;
  const siteHost = bareHost(start.hostname);
  const limit = Math.min(Math.max(crawl.crawl_limit || 500, 1), 5000);

  try {
    // robots.txt
    let robotsTxt = '', robots = null, robotsStatus = null;
    try {
      const r = await safeFetch(`${origin}/robots.txt`, { accept: 'text/plain,*/*', maxBytes: 500_000 });
      robotsStatus = r.status;
      if (r.status === 200) { robotsTxt = r.body.slice(0, 100000); robots = parseRobots(robotsTxt); }
    } catch { /* keine robots.txt */ }
    const aiAccess = Object.fromEntries(AI_BOTS.map(b => [b, isAllowed(robots, b, origin + '/')]));

    // llms.txt (GEO-Signal)
    let llmsTxt = null;
    try { const r = await safeFetch(`${origin}/llms.txt`, { accept: 'text/plain,text/markdown,*/*', maxBytes: 200_000 }); if (r.status === 200 && !/<html/i.test(r.body.slice(0, 500))) llmsTxt = { size: r.size }; } catch { /* */ }

    const sm = await collectSitemaps(origin, robots?.sitemaps || []);
    const sitemapSet = new Set(sm.urls.map(u => normalizeUrl(u, origin)).filter(Boolean));

    const seen = new Map(); // url -> depth
    const queue = [];
    const push = (u, depth) => {
      const n = normalizeUrl(u, origin);
      if (!n || seen.has(n) || seen.size >= limit * 3) return;
      const p = new URL(n);
      if (bareHost(p.hostname) !== siteHost || SKIP_EXT.test(p.pathname)) return;
      seen.set(n, depth);
      queue.push(n);
    };
    push(start.toString(), 0);
    for (const u of sitemapSet) push(u, 99);

    const results = [];
    const linkedFrom = new Map();
    let crawled = 0;
    const concurrency = 4;

    async function worker() {
      while (queue.length && crawled < limit) {
        const url = queue.shift();
        crawled++;
        const depth = seen.get(url);
        const rec = { url, depth: depth === 99 ? null : depth, inSitemap: sitemapSet.has(url) };
        if (crawl.respect_robots && robots && !isAllowed(robots, config.userAgent, url)) {
          rec.robotsBlocked = true;
          results.push(rec);
          continue;
        }
        try {
          const r = await safeFetch(url);
          rec.status = r.status;
          rec.finalUrl = r.finalUrl;
          rec.redirectChain = r.redirectChain;
          rec.contentType = r.contentType;
          rec.ms = r.ms;
          rec.size = r.size;
          rec.xRobots = r.headers.get('x-robots-tag');
          rec.robotsBlocked = robots ? !isAllowed(robots, 'Googlebot', url) : false;
          if (r.redirectChain.length) {
            // Weiterleitende URL wird als Weiterleitung gespeichert; das Ziel wird als eigene Seite gecrawlt
            rec.status = r.redirectChain[0].status;
            if (bareHost(new URL(r.finalUrl).hostname) === siteHost) push(r.finalUrl, (rec.depth ?? 0));
            rec.finalStatus = r.status;
          } else if (r.status === 200 && /html/i.test(r.contentType)) {
            rec.isHtml = true;
            const a = analyzeHtml(r.body, r.finalUrl, siteHost);
            rec.analysis = a;
            for (const l of a.links) {
              if (!l.internal) continue;
              if (!linkedFrom.has(l.href)) linkedFrom.set(l.href, []);
              const arr = linkedFrom.get(l.href);
              if (arr.length < 20) arr.push({ from: url, text: l.text });
              if (!l.nofollow) push(l.href, (rec.depth ?? 0) + 1);
            }
          }
        } catch (e) {
          rec.error = e.message.slice(0, 300);
        }
        results.push(rec);
        if (crawled % 10 === 0) await q('UPDATE crawls SET pages_crawled=$2, pages_found=$3 WHERE id=$1', [crawlId, crawled, seen.size]);
        await new Promise(r => setTimeout(r, 150)); // höflich bleiben
      }
    }
    await Promise.all(Array.from({ length: concurrency }, worker));

    // Externe Links stichprobenartig prüfen (max. 150 eindeutige Ziele)
    const externals = new Map();
    for (const r of results) for (const l of r.analysis?.links || []) if (!l.internal && externals.size < 150 && !externals.has(l.href)) externals.set(l.href, null);
    const extList = [...externals.keys()];
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (extList.length) {
        const u = extList.shift();
        try {
          let r = await safeFetch(u, { method: 'HEAD', readBody: false, timeoutMs: 10000 });
          if ([405, 403, 501].includes(r.status)) r = await safeFetch(u, { readBody: false, timeoutMs: 10000 });
          externals.set(u, { status: r.status, redirected: r.redirectChain.length > 0 });
        } catch (e) { externals.set(u, { status: 0, error: e.message.slice(0, 100) }); }
      }
    }));

    // Speichern
    const statusByUrl = new Map(results.map(r => [r.url, r.status ?? 0]));
    for (const r of results) {
      const a = r.analysis;
      const mr = [a?.metaRobots, r.xRobots].filter(Boolean).join(', ');
      const noindex = /noindex/i.test(mr);
      const canonicalOther = a?.canonical && normalizeUrl(a.canonical) !== normalizeUrl(r.finalUrl || r.url);
      const indexable = r.status === 200 && !!r.isHtml && !noindex && !r.robotsBlocked && !canonicalOther;
      await q(`INSERT INTO pages(crawl_id, site_id, url, final_url, status_code, redirect_chain, content_type, depth, in_sitemap, is_html,
          title, meta_description, h1, headings, canonical, meta_robots, x_robots_tag, robots_blocked, indexable, lang, has_viewport,
          word_count, text_hash, simhash, links_internal, links_external, links, images_total, images_no_alt, structured_data, schema_types,
          geo, load_ms, size_bytes, error)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35)
        ON CONFLICT (crawl_id, url) DO NOTHING`,
      [crawlId, crawl.site_id, r.url, r.finalUrl || null, r.status ?? null, JSON.stringify(r.redirectChain?.length ? [...r.redirectChain, { url: r.finalUrl, status: r.finalStatus, final: true }] : []), r.contentType || null, r.depth, r.inSitemap, !!r.isHtml,
        a?.title ?? null, a?.metaDescription ?? null, a?.h1 ?? null, a ? JSON.stringify(a.headings) : null, a?.canonical ?? null, a?.metaRobots || null, r.xRobots || null,
        !!r.robotsBlocked, indexable, a?.lang ?? null, a?.hasViewport ?? null, a?.wordCount ?? null, a?.textHash ?? null, a?.simhash ?? null,
        a?.internal ?? null, a?.external ?? null,
        a ? JSON.stringify(a.links.map(l => ({ ...l, status: l.internal ? statusByUrl.get(l.href) ?? null : externals.get(l.href)?.status ?? null }))) : null,
        a?.imagesTotal ?? null, a ? JSON.stringify(a.noAlt) : null, a ? JSON.stringify(a.sd) : null, a?.schemaTypes ?? null,
        a ? JSON.stringify({ ...a.geo, canonicalCount: a.canonicalCount }) : null, r.ms ?? null, r.size ?? null, r.error ?? null]);
    }

    const stats = {
      robotsStatus, aiAccess, llmsTxt, sitemapUrls: sitemapSet.size, limitReached: crawled >= limit && queue.length > 0,
      remainingQueue: queue.length, externalChecked: externals.size,
      startBlocked: !!(crawl.respect_robots && robots && !isAllowed(robots, config.userAgent, start.toString())),
      linkedFrom: Object.fromEntries([...linkedFrom].slice(0, 5000))
    };
    await q(`UPDATE crawls SET status='complete', finished_at=now(), pages_crawled=$2, pages_found=$3, robots_txt=$4, sitemaps=$5, stats=$6 WHERE id=$1`,
      [crawlId, crawled, seen.size, robotsTxt || null, JSON.stringify(sm.sitemaps), JSON.stringify(stats)]);
    return { crawled, found: seen.size };
  } catch (e) {
    await q(`UPDATE crawls SET status='error', finished_at=now(), error=$2 WHERE id=$1`, [crawlId, e.message.slice(0, 1000)]);
    await logError('Crawl fehlgeschlagen', { crawlId, error: e.message });
    throw e;
  }
}
