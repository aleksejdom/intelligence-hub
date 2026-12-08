// GEO-Modul: heuristischer GEO-Score, GEO-Aufgaben, Prompt-Vorschläge, Content-Gaps, KI-Sichtbarkeit
import { q, one, many } from '../lib/db.js';
import { latestCrawl, upsertTasks, containsKeyword } from './audit.js';
import { bareHost } from './crawler.js';

export const GEO_DISCLAIMER = 'Heuristischer GEO-Score (0–100) auf Basis öffentlich abrufbarer Seitensignale. Er misst die technische und inhaltliche Eignung für KI-Antwortsysteme – nicht die tatsächliche Sichtbarkeit in ChatGPT, Gemini, Perplexity & Co.';

const share = (arr, fn) => (arr.length ? arr.filter(fn).length / arr.length : 0);
const avg = (arr, fn) => (arr.length ? arr.reduce((s, x) => s + (fn(x) || 0), 0) / arr.length : 0);
const pts = (max, ratio) => Math.round(max * Math.max(0, Math.min(1, ratio)) * 10) / 10;
const pct = r => `${Math.round(r * 100)} %`;

export async function runGeoAudit(siteId) {
  const crawl = await latestCrawl(siteId);
  if (!crawl) throw new Error('Kein abgeschlossener Crawl vorhanden – bitte zuerst crawlen');
  const site = await one('SELECT * FROM sites WHERE id=$1', [siteId]);
  const pages = await many('SELECT url, depth, status_code, indexable, word_count, h1, headings, schema_types, structured_data, geo, title, final_url FROM pages WHERE crawl_id=$1 AND is_html', [crawl.id]);
  const content = pages.filter(p => p.indexable);
  const g = p => p.geo || {};
  const stats = crawl.stats || {};
  const ai = stats.aiAccess || {};
  const keyBots = ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'];
  const botsAllowed = keyBots.filter(b => ai[b] !== false);
  const kws = await many('SELECT keyword FROM keywords WHERE site_id=$1 AND tracked', [siteId]);
  const allUrls = pages.map(p => (p.final_url || p.url).toLowerCase());
  const has = re => allUrls.some(u => re.test(u)) || pages.some(p => re.test((p.title || '').toLowerCase()));
  const covered = kws.filter(k => content.some(p => containsKeyword(`${p.title} ${(p.headings || []).filter(h => h.level <= 3).map(h => h.text).join(' ')}`, k.keyword)));
  const orgPages = content.filter(p => g(p).orgSchema);
  const c = [];
  const add = (category, name, max, ratio, detail, tip) => c.push({ category, name, max, points: pts(max, ratio), detail, tip, pass: ratio >= 0.8 });

  // 1. Technische Zugänglichkeit (20)
  add('Technische Zugänglichkeit', 'Indexierbare HTML-Seiten', 6, share(pages, p => p.indexable), `${pct(share(pages, p => p.indexable))} der gecrawlten HTML-Seiten sind indexierbar`, 'Fehlerseiten, noindex und abweichende Canonicals reduzieren.');
  add('Technische Zugänglichkeit', 'KI-Crawler in robots.txt erlaubt', 8, botsAllowed.length / keyBots.length, `Erlaubt: ${botsAllowed.join(', ') || 'keine'}${keyBots.length - botsAllowed.length ? ' · Gesperrt: ' + keyBots.filter(b => !botsAllowed.includes(b)).join(', ') : ''}`, 'GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot und Google-Extended nicht pauschal per robots.txt sperren, sofern KI-Sichtbarkeit gewünscht ist.');
  add('Technische Zugänglichkeit', 'Inhalt im HTML ausgeliefert', 4, share(content, p => (p.word_count || 0) >= 150), `${pct(share(content, p => (p.word_count || 0) >= 150))} der Seiten liefern ≥150 Wörter ohne JavaScript`, 'Wichtige Inhalte serverseitig rendern – viele KI-Crawler führen kein JavaScript aus.');
  add('Technische Zugänglichkeit', 'llms.txt vorhanden', 2, stats.llmsTxt ? 1 : 0, stats.llmsTxt ? '/llms.txt gefunden' : 'Keine /llms.txt', 'Optional: /llms.txt mit Kurzbeschreibung und wichtigsten URLs bereitstellen (noch kein etablierter Standard).');
  // 2. Strukturierte Daten (15)
  add('Strukturierte Daten', 'Seiten mit gültigen strukturierten Daten', 6, share(content, p => (p.schema_types || []).length > 0), `${pct(share(content, p => (p.schema_types || []).length > 0))} der Seiten`, 'Passende Schema.org-Typen (Article, Service, FAQPage, MedicalBusiness …) als JSON-LD ergänzen.');
  add('Strukturierte Daten', 'Organisation / LocalBusiness ausgezeichnet', 5, orgPages.length ? 1 : 0, orgPages.length ? `Auf ${orgPages.length} Seite(n)` : 'Nicht gefunden', 'Organization bzw. LocalBusiness mit Name, Adresse, Telefon, Logo und sameAs auszeichnen.');
  add('Strukturierte Daten', 'Ergänzende Typen (FAQ, Breadcrumb, Article)', 4, Math.min(1, (share(content, p => g(p).hasFaq) + share(content, p => g(p).breadcrumbs) + share(content, p => /article|blogposting|newsarticle/i.test((p.schema_types || []).join(',')))) * 1.5), 'FAQ-, Breadcrumb- und Artikel-Auszeichnungen', 'Breadcrumbs und – wo inhaltlich passend – FAQ- oder Artikel-Markup ergänzen.');
  // 3. Zitierfähigkeit (20)
  add('Zitierfähigkeit', 'Prägnante, eigenständige Absätze', 8, avg(content, p => Math.min(1, (g(p).quotable || 0) / 3)), `Ø ${avg(content, p => g(p).quotable).toFixed(1)} zitierfähige Absätze (25–90 Wörter) je Seite`, 'Kernaussagen in kurzen, in sich verständlichen Absätzen formulieren (Antwort zuerst, dann Details).');
  add('Zitierfähigkeit', 'Listen und Tabellen', 4, share(content, p => (g(p).lists || 0) >= 3 || (g(p).tables || 0) > 0), `${pct(share(content, p => (g(p).lists || 0) >= 3 || (g(p).tables || 0) > 0))} der Seiten nutzen Listen/Tabellen`, 'Abläufe, Vergleiche und Fakten als Listen oder Tabellen strukturieren.');
  add('Zitierfähigkeit', 'Fragen & Antworten', 5, Math.min(1, share(content, p => (g(p).questionHeadings || 0) > 0 || g(p).hasFaq) * 2), `${pct(share(content, p => (g(p).questionHeadings || 0) > 0 || g(p).hasFaq))} der Seiten beantworten explizite Fragen`, 'Typische Nutzerfragen als Zwischenüberschriften aufnehmen und direkt beantworten.');
  add('Zitierfähigkeit', 'Konkrete Fakten & Zahlen', 3, share(content, p => (g(p).numbers || 0) >= 2), `${pct(share(content, p => (g(p).numbers || 0) >= 2))} der Seiten enthalten konkrete Werte`, 'Konkrete Angaben (Dauer, Preise ab, Anzahl, Prozent) statt allgemeiner Formulierungen nutzen.');
  // 4. Informationsqualität (15)
  add('Informationsqualität', 'Inhaltstiefe', 6, avg(content, p => Math.min(1, (p.word_count || 0) / 500)), `Ø ${Math.round(avg(content, p => p.word_count))} Wörter je Seite`, 'Hauptseiten auf ausreichend Tiefe prüfen (Leistungsseiten typischerweise 500+ Wörter).');
  add('Informationsqualität', 'Saubere Überschriftenstruktur', 5, share(content, p => (p.h1 || []).length === 1 && (p.headings || []).filter(h => h.level === 2).length >= 2), `${pct(share(content, p => (p.h1 || []).length === 1 && (p.headings || []).filter(h => h.level === 2).length >= 2))} mit genau einer H1 und ≥2 H2`, 'Inhalte mit einer H1 und aussagekräftigen H2/H3 gliedern.');
  add('Informationsqualität', 'Aktualitätssignale', 4, share(content, p => !!g(p).modified), `${pct(share(content, p => !!g(p).modified))} mit Veröffentlichungs-/Änderungsdatum`, 'dateModified/datePublished in strukturierten Daten oder sichtbar ausgeben.');
  // 5. Entitäten & Themenabdeckung (15)
  add('Entitäten & Themen', 'Entität mit sameAs-Profilen', 5, content.some(p => g(p).sameAs) ? 1 : 0, content.some(p => g(p).sameAs) ? 'sameAs vorhanden' : 'Keine sameAs-Verknüpfungen', 'In Organization/LocalBusiness per sameAs auf Google-Unternehmensprofil, Branchenverzeichnisse und Social-Profile verweisen.');
  add('Entitäten & Themen', 'NAP: Adresse & Telefon', 4, (content.some(p => g(p).address) ? 0.5 : 0) + (content.some(p => g(p).phone) ? 0.5 : 0), `${content.some(p => g(p).address) ? 'Adresse ✓' : 'Adresse ✗'} · ${content.some(p => g(p).phone) ? 'Telefon ✓' : 'Telefon ✗'}`, 'Name, Adresse und Telefonnummer einheitlich und maschinenlesbar angeben.');
  add('Entitäten & Themen', 'Abdeckung der Projekt-Keywords', 6, kws.length ? covered.length / kws.length : 0.5, kws.length ? `${covered.length} von ${kws.length} getrackten Keywords haben eine passende Seite (Title/H1–H3)` : 'Noch keine getrackten Keywords – neutral bewertet', 'Für jedes Kernthema eine klar zugeordnete Seite mit passender Überschrift bereitstellen.');
  // 6. Autoren & Vertrauen (15)
  add('Autoren & Vertrauen', 'Autoren-/Verantwortlichenangaben', 5, share(content.filter(p => (p.depth ?? 9) > 0), p => g(p).author), `${pct(share(content.filter(p => (p.depth ?? 9) > 0), p => g(p).author))} der Unterseiten mit Autorenangabe`, 'Fachliche Autoren bzw. Verantwortliche mit Qualifikation nennen (Person-Schema, Autorenbox).');
  const trustPages = [/impressum|imprint/, /datenschutz|privacy/, /kontakt|contact/, /ueber-uns|über-uns|about|team|praxis/];
  add('Autoren & Vertrauen', 'Vertrauensseiten (Impressum, Datenschutz, Kontakt, Über uns)', 6, trustPages.filter(re => has(re)).length / trustPages.length, `${trustPages.filter(re => has(re)).length} von 4 gefunden`, 'Impressum, Datenschutz, Kontakt und eine Über-uns-/Team-Seite verlinken.');
  add('Autoren & Vertrauen', 'HTTPS', 2, site.url.startsWith('https://') ? 1 : 0, site.url.startsWith('https://') ? 'HTTPS aktiv' : 'Kein HTTPS', 'Website vollständig über HTTPS ausliefern.');
  add('Autoren & Vertrauen', 'Quellenverweise', 2, share(content, p => (g(p).extRefs || 0) > 0), `${pct(share(content, p => (g(p).extRefs || 0) > 0))} der Seiten verweisen auf externe Quellen`, 'Aussagen mit Verweisen auf Fachquellen, Leitlinien oder Studien belegen.');

  const score = Math.round(c.reduce((s, x) => s + x.points, 0));
  const categories = {};
  for (const x of c) { categories[x.category] = categories[x.category] || { points: 0, max: 0 }; categories[x.category].points += x.points; categories[x.category].max += x.max; }
  const pageScores = content.map(p => ({ url: p.url, score: pageScore(p) })).sort((a, b) => a.score - b.score);
  const audit = await one(`INSERT INTO geo_audits(site_id, crawl_id, score, breakdown, pages) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [siteId, crawl.id, score, JSON.stringify({ criteria: c, categories, pageScores: pageScores.slice(0, 500), disclaimer: GEO_DISCLAIMER, aiAccess: ai }), content.length]);

  await upsertTasks(siteId, 'geo', geoTasks(c, content, ai, keyBots, kws, covered));
  return audit;
}

export function pageScore(p) {
  const g = p.geo || {};
  let s = 0;
  s += Math.min(20, (g.quotable || 0) * 5);
  s += (p.schema_types || []).length ? 15 : 0;
  s += Math.min(15, (p.word_count || 0) / 40);
  s += (p.h1 || []).length === 1 ? 10 : 0;
  s += (p.headings || []).filter(h => h.level === 2).length >= 2 ? 10 : 0;
  s += (g.questionHeadings || 0) > 0 || g.hasFaq ? 10 : 0;
  s += (g.lists || 0) >= 3 || (g.tables || 0) > 0 ? 5 : 0;
  s += g.author ? 5 : 0;
  s += g.modified ? 5 : 0;
  s += (g.extRefs || 0) > 0 ? 5 : 0;
  return Math.round(Math.min(100, s));
}

function geoTasks(criteria, content, ai, keyBots, kws, covered) {
  const t = [];
  const blocked = keyBots.filter(b => ai[b] === false);
  if (blocked.length) t.push({ url: null, code: 'geo_bots_blocked', element: '/robots.txt', current_state: `Gesperrt: ${blocked.join(', ')}`, problem: 'KI-Crawler sind per robots.txt ausgeschlossen', recommendation: `Prüfen, ob die Sperre gewollt ist. Für KI-Sichtbarkeit z. B. „User-agent: ${blocked[0]}“ mit „Allow: /“ ergänzen bzw. Disallow entfernen.`, reasoning: 'Gesperrte KI-Crawler können Inhalte nicht als Quelle erfassen.', priority: 'high', importance: 60 });
  for (const p of content) {
    const g = p.geo || {};
    const imp = p.depth === 0 ? 50 : p.depth === 1 ? 30 : 10;
    if ((p.word_count || 0) >= 300 && (g.quotable || 0) === 0) t.push({ url: p.url, importance: imp, code: 'geo_no_quotable', element: 'Absatzstruktur', current_state: `${g.paragraphs || 0} Absätze, davon ${g.longParas || 0} sehr lang (>150 Wörter)`, problem: 'Keine kurzen, eigenständig zitierbaren Absätze', recommendation: 'Kernaussagen in 2–4 Sätzen pro Absatz formulieren; jeden Abschnitt mit einer direkten Antwort beginnen.', reasoning: 'KI-Systeme übernehmen bevorzugt kompakte, in sich verständliche Textpassagen.', priority: 'medium' });
    if ((p.word_count || 0) >= 300 && !(g.questionHeadings > 0) && !g.hasFaq && (p.depth ?? 9) <= 2) t.push({ url: p.url, importance: imp, code: 'geo_no_questions', element: 'Zwischenüberschriften', current_state: (p.headings || []).filter(h => h.level === 2).slice(0, 5).map(h => h.text).join(' | ') || '(keine H2)', problem: 'Keine Nutzerfragen beantwortet', recommendation: 'Häufige Fragen der Zielgruppe als H2/H3 formulieren (z. B. „Wie läuft … ab?“, „Was kostet …?“) und direkt darunter beantworten.', reasoning: 'Fragebasierte Struktur entspricht der Art, wie Nutzer KI-Assistenten befragen.', priority: 'low' });
    if ((p.depth ?? 9) > 0 && (p.word_count || 0) >= 400 && !g.author) t.push({ url: p.url, importance: imp, code: 'geo_no_author', element: 'Autorenangabe', current_state: 'Keine Autoren-/Verantwortlichenangabe gefunden', problem: 'Fachlicher Urheber nicht erkennbar', recommendation: 'Autor bzw. fachlich verantwortliche Person mit Qualifikation sichtbar nennen und als Person-Schema auszeichnen.', reasoning: 'Erkennbare Expertise stärkt Vertrauenssignale (E-E-A-T) – relevant für Suchmaschinen und KI-Systeme.', priority: 'low' });
    if ((p.word_count || 0) >= 300 && !(p.schema_types || []).length) t.push({ url: p.url, importance: imp, code: 'geo_no_schema', element: 'Strukturierte Daten', current_state: '(keine)', problem: 'Seite ohne strukturierte Daten', recommendation: 'Passenden Schema.org-Typ (z. B. Service, Article, MedicalProcedure, FAQPage) als JSON-LD ergänzen.', reasoning: 'Strukturierte Daten machen Entitäten und Fakten maschinenlesbar.', priority: 'low' });
    if ((p.word_count || 0) >= 400 && !g.modified) t.push({ url: p.url, importance: imp - 5, code: 'geo_no_date', element: 'Aktualitätsangabe', current_state: '(kein Datum gefunden)', problem: 'Kein Veröffentlichungs- oder Änderungsdatum', recommendation: 'dateModified in JSON-LD bzw. sichtbares „Zuletzt aktualisiert“ ergänzen.', reasoning: 'Aktualität ist ein Auswahlkriterium für KI-Antworten.', priority: 'low' });
  }
  for (const k of kws) if (!covered.includes(k)) t.push({ url: null, importance: 30, code: 'geo_topic_gap', keyword: k.keyword, element: 'Themenabdeckung', current_state: 'Keine Seite mit passendem Title/H1–H3', problem: `Thema „${k.keyword}“ nicht eindeutig abgedeckt`, recommendation: `Eigene Seite oder klar benannten Abschnitt zu „${k.keyword}“ erstellen (Definition, Ablauf, Kosten, FAQ).`, reasoning: 'Ohne passende Inhalte kann die Website zu diesem Thema nicht als Quelle dienen.', priority: 'medium' });
  for (const x of criteria) if (!x.pass && ['Organisation / LocalBusiness ausgezeichnet', 'Entität mit sameAs-Profilen', 'NAP: Adresse & Telefon', 'Vertrauensseiten (Impressum, Datenschutz, Kontakt, Über uns)'].includes(x.name)) {
    t.push({ url: null, importance: 40, code: 'geo_site_' + x.name.slice(0, 20).replace(/\W+/g, '_').toLowerCase(), element: x.name, current_state: x.detail, problem: `${x.name}: unvollständig`, recommendation: x.tip, reasoning: `GEO-Kriterium „${x.name}“ (${x.points}/${x.max} Punkte).`, priority: 'medium' });
  }
  return t;
}

// ---------------- Prompt-Vorschläge (regelbasiert, keine KI-Generierung) ----------------
export async function suggestPrompts(siteId) {
  const site = await one('SELECT * FROM sites WHERE id=$1', [siteId]);
  const kws = await many('SELECT keyword, search_volume FROM keywords WHERE site_id=$1 ORDER BY tracked DESC, search_volume DESC NULLS LAST LIMIT 15', [siteId]);
  const crawl = await latestCrawl(siteId);
  const qHeadings = crawl ? await many(`SELECT DISTINCT h->>'text' AS t FROM pages p, jsonb_array_elements(COALESCE(p.headings,'[]'::jsonb)) h
    WHERE p.crawl_id=$1 AND (h->>'level')::int <= 3 AND (h->>'text') ~* '(\\?$|^(wie|was|wann|welche|warum|wo|wer|kann|muss) )' LIMIT 20`, [crawl.id]) : [];
  const existing = new Set((await many('SELECT lower(prompt) p FROM geo_prompts WHERE site_id=$1', [siteId])).map(r => r.p));
  const city = site.location_name && site.location_name !== 'Germany' ? site.location_name.split(',')[0] : null;
  const out = [];
  for (const k of kws) {
    const kw = k.keyword;
    out.push({ prompt: `Welche Anbieter für ${kw}${city ? ' in ' + city : ''} kannst du empfehlen?`, topic: kw, reason: 'Empfehlungsfrage zu Projekt-Keyword' });
    out.push({ prompt: `Was sollte ich bei ${kw} beachten?`, topic: kw, reason: 'Informationsfrage zu Projekt-Keyword' });
    out.push({ prompt: `Was kostet ${kw}?`, topic: kw, reason: 'Kostenfrage (hohe Kaufnähe)' });
  }
  for (const h of qHeadings) out.push({ prompt: h.t, topic: null, reason: 'Frage aus eigener Website-Überschrift' });
  if (site.brand_terms?.length) out.push({ prompt: `Was weißt du über ${site.brand_terms[0]}?`, topic: 'Marke', reason: 'Markenwahrnehmung' }, { prompt: `Welche Erfahrungen gibt es mit ${site.brand_terms[0]}?`, topic: 'Marke', reason: 'Reputationsfrage' });
  const seen = new Set();
  return out.filter(o => { const k = o.prompt.toLowerCase(); if (seen.has(k) || existing.has(k)) return false; seen.add(k); return true; }).slice(0, 40);
}

// ---------------- Content-Gaps ----------------
export async function contentGaps(siteId) {
  const crawl = await latestCrawl(siteId);
  const site = await one('SELECT * FROM sites WHERE id=$1', [siteId]);
  const pages = crawl ? await many('SELECT url, title, headings FROM pages WHERE crawl_id=$1 AND indexable', [crawl.id]) : [];
  const corpus = pages.map(p => `${p.title} ${(p.headings || []).map(h => h.text).join(' ')}`);
  const coveredBy = term => pages.find((p, i) => containsKeyword(corpus[i], term))?.url || null;
  const kws = await many('SELECT keyword, search_volume, source FROM keywords WHERE site_id=$1', [siteId]);
  const prompts = await many('SELECT prompt, topic FROM geo_prompts WHERE site_id=$1 AND active', [siteId]);
  const topics = [];
  for (const k of kws) { const u = coveredBy(k.keyword); topics.push({ type: 'keyword', topic: k.keyword, volume: k.search_volume, covered: !!u, url: u, source: k.source }); }
  for (const p of prompts) if (p.topic) { const u = coveredBy(p.topic); if (!topics.some(t => t.topic === p.topic)) topics.push({ type: 'prompt', topic: p.topic, covered: !!u, url: u }); }
  // Von KI-Antworten zitierte Fremdquellen (Wettbewerb um Zitate)
  const host = bareHost(new URL(site.url).hostname);
  const cited = await many(`SELECT c->>'domain' AS domain, COUNT(*)::int AS n, array_agg(DISTINCT o.provider) AS providers, bool_or(o.mode='test') AS has_test
    FROM geo_observations o, jsonb_array_elements(o.citations) c WHERE o.site_id=$1 GROUP BY 1 ORDER BY 2 DESC LIMIT 30`, [siteId]);
  return { topics: topics.sort((a, b) => Number(a.covered) - Number(b.covered) || (b.volume || 0) - (a.volume || 0)), citedDomains: cited.filter(c => c.domain && bareHost(c.domain) !== host) };
}

// ---------------- Antwort-Analyse ----------------
const URL_RE = /https?:\/\/[^\s)\]"'<>]+/g;
export function analyzeAnswer(answer, { brandTerms = [], siteHost, competitors = [], citations = [] }) {
  const text = answer || '';
  const lower = text.toLowerCase();
  const urls = [...new Set([...(citations || []).map(c => (typeof c === 'string' ? c : c.url)).filter(Boolean), ...(text.match(URL_RE) || [])])];
  const paragraphs = text.split(/\n\s*\n/);
  const cites = urls.map((u, i) => {
    let domain = null;
    try { domain = bareHost(new URL(u).hostname); } catch { /* */ }
    const segIdx = paragraphs.findIndex(p => p.includes(u));
    const meta = (citations || []).find(c => typeof c === 'object' && c.url === u) || {};
    return { url: u, domain, position: i + 1, segment: meta.segment || (segIdx >= 0 ? paragraphs[segIdx].replace(URL_RE, '').trim().slice(0, 400) : null), title: meta.title || null };
  });
  const mentions = [];
  for (const b of brandTerms.filter(Boolean)) { const i = lower.indexOf(b.toLowerCase()); if (i >= 0) mentions.push({ name: b, type: 'brand', context: text.slice(Math.max(0, i - 120), i + 160) }); }
  for (const c of competitors) {
    const name = c.replace(/\.(de|com|net|org|info|at|ch|eu)$/i, '');
    const i = lower.indexOf(c.toLowerCase()) >= 0 ? lower.indexOf(c.toLowerCase()) : lower.indexOf(name.toLowerCase());
    if (i >= 0) mentions.push({ name: c, type: 'competitor', context: text.slice(Math.max(0, i - 120), i + 160) });
  }
  return {
    mentions,
    citations: cites,
    brand_mentioned: mentions.some(m => m.type === 'brand'),
    site_cited: cites.some(c => c.domain && (c.domain === siteHost || c.domain.endsWith('.' + siteHost)))
  };
}

export async function storeObservation({ siteId, promptId, provider, mode, answer, rawPayload, citations }) {
  const site = await one('SELECT * FROM sites WHERE id=$1', [siteId]);
  const host = bareHost(new URL(site.url).hostname);
  const comps = (await many('SELECT domain FROM competitors WHERE site_id=$1', [siteId])).map(c => c.domain);
  const brand = site.brand_terms?.length ? site.brand_terms : [site.name];
  const a = analyzeAnswer(answer, { brandTerms: brand, siteHost: host, competitors: comps, citations });
  return one(`INSERT INTO geo_observations(site_id, prompt_id, provider, mode, answer_raw, raw_payload, brand_mentioned, site_cited, mentions, citations)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
  [siteId, promptId || null, provider, mode, answer || null, rawPayload ? JSON.stringify(rawPayload) : null, a.brand_mentioned, a.site_cited, JSON.stringify(a.mentions), JSON.stringify(a.citations)]);
}
