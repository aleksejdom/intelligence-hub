// Technischer SEO-Audit + Onpage-Analyse -> priorisierte, konkrete Optimierungsaufgaben (keine KI-Texte)
import crypto from 'node:crypto';
import { q, many, one } from '../lib/db.js';
import { hamming, normalizeUrl } from './crawler.js';

const fp = (...parts) => crypto.createHash('sha1').update(parts.join('|')).digest('hex');
const PRIO_SCORE = { high: 3, medium: 2, low: 1 };
const short = (s, n = 160) => (s && s.length > n ? s.slice(0, n) + '…' : s);

export async function latestCrawl(siteId) {
  return one(`SELECT * FROM crawls WHERE site_id=$1 AND status='complete' ORDER BY finished_at DESC LIMIT 1`, [siteId]);
}

export async function upsertTasks(siteId, module, tasks, { scopeCodes = null } = {}) {
  const runStart = new Date();
  for (const t of tasks) {
    const importance = t.importance || 0;
    const impact = PRIO_SCORE[t.priority] * 100 + importance;
    await q(`INSERT INTO tasks(site_id, module, code, fingerprint, url, element, current_state, problem, keyword, recommendation, reasoning, priority, impact_score, last_seen_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())
      ON CONFLICT (site_id, fingerprint) DO UPDATE SET current_state=EXCLUDED.current_state, problem=EXCLUDED.problem, keyword=EXCLUDED.keyword,
        recommendation=EXCLUDED.recommendation, reasoning=EXCLUDED.reasoning, priority=EXCLUDED.priority, impact_score=EXCLUDED.impact_score,
        element=EXCLUDED.element, last_seen_at=now(),
        status=CASE WHEN tasks.auto_resolved THEN 'open' ELSE tasks.status END, auto_resolved=false, updated_at=now()`,
    [siteId, module, t.code, t.fingerprint || fp(t.code, t.url || '', t.element || '', t.keyword || ''), t.url || null, short(t.element, 300), short(t.current_state, 600), t.problem,
      t.keyword || null, t.recommendation, t.reasoning || null, t.priority, impact]);
  }
  // Nicht mehr festgestellte offene Aufgaben automatisch als erledigt markieren
  const params = [siteId, module, runStart];
  let scope = '';
  if (scopeCodes) { params.push(scopeCodes); scope = ' AND code = ANY($4)'; }
  const r = await q(`UPDATE tasks SET status='done', auto_resolved=true, updated_at=now(), note=COALESCE(note,'') || ' [automatisch erledigt: bei letzter Prüfung nicht mehr festgestellt]'
    WHERE site_id=$1 AND module=$2 AND last_seen_at < $3 AND status IN ('open','in_progress')${scope}`, params);
  return { upserted: tasks.length, autoResolved: r.rowCount };
}

export async function runSeoAudit(siteId) {
  const crawl = await latestCrawl(siteId);
  if (!crawl) throw new Error('Kein abgeschlossener Crawl vorhanden');
  const pages = await many('SELECT * FROM pages WHERE crawl_id=$1', [crawl.id]);
  const keywords = await many('SELECT * FROM keywords WHERE site_id=$1 AND tracked', [siteId]);
  const tasks = [];
  const html = pages.filter(p => p.is_html && p.status_code === 200);
  const indexable = html.filter(p => p.indexable);
  const byUrl = new Map(pages.map(p => [p.url, p]));
  const importance = p => (p.depth === 0 ? 50 : p.depth === 1 ? 30 : p.depth === 2 ? 15 : 5) + (p.in_sitemap ? 10 : 0);
  const add = (p, t) => tasks.push({ url: p?.url, importance: p ? importance(p) : 20, ...t });
  const linkedFrom = crawl.stats?.linkedFrom || {};
  const sources = u => (linkedFrom[u] || []).slice(0, 3).map(x => x.from).join(', ');

  // --- Statuscodes, Fehler, Weiterleitungen ---
  for (const p of pages) {
    if (p.error) add(p, { code: 'fetch_error', element: 'HTTP-Abruf', current_state: p.error, problem: 'Seite konnte nicht abgerufen werden', recommendation: 'Erreichbarkeit, Server-Antwortzeit und Firewall-/Bot-Schutz für diese URL prüfen.', reasoning: 'Nicht abrufbare Seiten können weder gecrawlt noch indexiert werden.', priority: 'high' });
    else if (p.status_code >= 400) add(p, { code: 'http_error', element: `HTTP-Status ${p.status_code}`, current_state: `Status ${p.status_code}. Verlinkt von: ${sources(p.url) || '– (Sitemap)'}`, problem: `Fehlerhafte Seite (${p.status_code})`, recommendation: p.in_sitemap ? 'URL aus der Sitemap entfernen oder Seite wiederherstellen bzw. per 301 auf passende Zielseite weiterleiten.' : 'Interne Links auf diese URL korrigieren oder per 301 auf eine passende Seite weiterleiten.', reasoning: 'Defekte Seiten verschwenden Crawl-Budget, vererben keine Linksignale und verschlechtern die Nutzererfahrung.', priority: 'high' });
    const chain = (p.redirect_chain || []).filter(c => !c.final);
    const fin = (p.redirect_chain || []).find(c => c.final);
    if (fin && (fin.status >= 400 || !fin.status)) add(p, { code: 'redirect_broken', element: 'Weiterleitungsziel', current_state: `${p.url} → ${fin.url} (Status ${fin.status || 'Fehler'})`, problem: 'Weiterleitung auf fehlerhafte Seite', recommendation: 'Weiterleitung auf eine erreichbare, thematisch passende Seite ändern.', reasoning: 'Weiterleitungen ins Leere führen zu Fehlerseiten für Nutzer und Crawler.', priority: 'high' });
    if (chain.length > 1) add(p, { code: 'redirect_chain', element: 'Weiterleitungskette', current_state: chain.map(c => `${c.status} ${c.url}`).join(' → ') + ' → ' + (fin?.url || p.final_url), problem: `Weiterleitungskette mit ${chain.length} Stationen`, recommendation: `Direkt auf die finale URL ${fin?.url || p.final_url} weiterleiten und interne Links auf die Ziel-URL aktualisieren.`, reasoning: 'Ketten verlangsamen das Crawling und können Linksignale abschwächen.', priority: 'medium' });
    if (chain.some(c => c.status === 302 || c.status === 307)) add(p, { code: 'temp_redirect', element: 'Weiterleitungstyp', current_state: chain.map(c => `${c.status} ${c.url}`).join(' → '), problem: 'Temporäre Weiterleitung (302/307) statt 301', recommendation: 'Falls die Weiterleitung dauerhaft ist, auf 301 bzw. 308 umstellen.', reasoning: 'Temporäre Weiterleitungen signalisieren Suchmaschinen, die alte URL weiterhin zu indexieren.', priority: 'low' });
    if (p.in_sitemap && (p.status_code !== 200 || (p.indexable === false && p.is_html))) add(p, { code: 'sitemap_non_indexable', element: 'XML-Sitemap', current_state: `Status ${p.status_code}${p.meta_robots ? ', robots: ' + p.meta_robots : ''}${p.canonical && p.canonical !== p.url ? ', Canonical: ' + p.canonical : ''}`, problem: 'Nicht indexierbare URL in der Sitemap', recommendation: 'Nur indexierbare, kanonische URLs mit Status 200 in die Sitemap aufnehmen.', reasoning: 'Widersprüchliche Signale zwischen Sitemap und Seite erschweren die Indexierung.', priority: 'medium' });
    if (p.robots_blocked && (p.in_sitemap || linkedFrom[p.url])) add(p, { code: 'robots_blocked', element: 'robots.txt', current_state: 'Per robots.txt für Googlebot gesperrt', problem: 'Verlinkte oder in Sitemap enthaltene URL ist per robots.txt blockiert', recommendation: 'Prüfen, ob die Sperre gewollt ist; falls nicht, Disallow-Regel in robots.txt anpassen.', reasoning: 'Gesperrte Seiten können nicht gecrawlt werden; Inhalte bleiben unsichtbar.', priority: 'medium' });
  }

  // --- Onpage je HTML-Seite ---
  const titleMap = new Map(), descMap = new Map();
  for (const p of indexable) {
    if (p.title) { const k = p.title.toLowerCase(); titleMap.set(k, [...(titleMap.get(k) || []), p]); }
    if (p.meta_description) { const k = p.meta_description.toLowerCase(); descMap.set(k, [...(descMap.get(k) || []), p]); }
  }
  for (const p of html) {
    const t = p.title || '';
    if (!t) add(p, { code: 'title_missing', element: '<title>', current_state: '(leer)', problem: 'Title-Tag fehlt', recommendation: 'Eindeutigen Title (ca. 30–60 Zeichen) mit dem Hauptthema der Seite ergänzen.', reasoning: 'Der Title ist eines der wichtigsten Relevanzsignale und erscheint als Überschrift im Suchergebnis.', priority: 'high' });
    else if (t.length > 60) add(p, { code: 'title_long', element: '<title>', current_state: `${t} (${t.length} Zeichen)`, problem: 'Title zu lang – wird im Suchergebnis vermutlich gekürzt', recommendation: 'Title auf ca. 50–60 Zeichen kürzen, wichtigste Begriffe nach vorne.', reasoning: 'Gekürzte Titles verlieren Aussagekraft und Klickrate.', priority: 'low' });
    else if (t.length < 25) add(p, { code: 'title_short', element: '<title>', current_state: `${t} (${t.length} Zeichen)`, problem: 'Title sehr kurz', recommendation: 'Title um Hauptleistung, Ort oder Nutzen ergänzen (Ziel: 30–60 Zeichen).', reasoning: 'Kurze Titles nutzen den verfügbaren Platz nicht und decken wenige Suchbegriffe ab.', priority: 'low' });
    const d = p.meta_description || '';
    if (!d) add(p, { code: 'desc_missing', element: 'meta description', current_state: '(leer)', problem: 'Meta-Description fehlt', recommendation: 'Prägnante Beschreibung (ca. 120–155 Zeichen) mit Nutzen und Handlungsaufforderung ergänzen.', reasoning: 'Ohne Description wählt Google selbst einen Textausschnitt – oft weniger überzeugend.', priority: 'medium' });
    else if (d.length > 160) add(p, { code: 'desc_long', element: 'meta description', current_state: `${short(d, 200)} (${d.length} Zeichen)`, problem: 'Meta-Description zu lang', recommendation: 'Auf ca. 120–155 Zeichen kürzen.', reasoning: 'Lange Beschreibungen werden abgeschnitten.', priority: 'low' });
    else if (d.length < 70) add(p, { code: 'desc_short', element: 'meta description', current_state: `${d} (${d.length} Zeichen)`, problem: 'Meta-Description sehr kurz', recommendation: 'Beschreibung auf ca. 120–155 Zeichen erweitern (Leistung, Nutzen, Ort).', reasoning: 'Kurze Beschreibungen nutzen die Snippet-Fläche nicht aus.', priority: 'low' });
    const h1 = p.h1 || [];
    if (!h1.length) add(p, { code: 'h1_missing', element: '<h1>', current_state: '(keine H1)', problem: 'H1-Überschrift fehlt', recommendation: 'Eine eindeutige H1 ergänzen, die das Hauptthema der Seite benennt.', reasoning: 'Die H1 signalisiert Nutzern und Suchmaschinen das zentrale Thema.', priority: 'high' });
    else if (h1.length > 1) add(p, { code: 'h1_multiple', element: '<h1>', current_state: h1.map(x => `„${short(x, 60)}“`).join(', '), problem: `${h1.length} H1-Überschriften`, recommendation: 'Nur eine H1 verwenden, weitere Überschriften als H2/H3 auszeichnen.', reasoning: 'Mehrere H1 verwässern die thematische Gewichtung.', priority: 'low' });
    const hs = p.headings || [];
    for (let i = 1; i < hs.length; i++) {
      if (hs[i].level > hs[i - 1].level + 1) { add(p, { code: 'heading_skip', element: `<h${hs[i].level}> „${short(hs[i].text, 80)}“`, current_state: `H${hs[i - 1].level} → H${hs[i].level}`, problem: 'Übersprungene Überschriftenebene', recommendation: `Überschrift als H${hs[i - 1].level + 1} auszeichnen oder Hierarchie korrigieren.`, reasoning: 'Eine lückenlose Hierarchie erleichtert das Verständnis der Inhaltsstruktur (auch für KI-Systeme).', priority: 'low' }); break; }
    }
    const canonCount = p.geo?.canonicalCount || 0;
    if (!p.canonical) add(p, { code: 'canonical_missing', element: '<link rel="canonical">', current_state: '(fehlt)', problem: 'Canonical-Tag fehlt', recommendation: 'Selbstreferenzierenden Canonical-Tag auf die bevorzugte URL setzen.', reasoning: 'Canonicals verhindern, dass Parameter- oder Varianten-URLs als Duplikate gewertet werden.', priority: 'medium' });
    else if (canonCount > 1) add(p, { code: 'canonical_multiple', element: '<link rel="canonical">', current_state: `${canonCount} Canonical-Tags`, problem: 'Mehrere Canonical-Tags', recommendation: 'Nur einen Canonical-Tag ausgeben (häufig doppelte Ausgabe durch Theme + SEO-Plugin).', reasoning: 'Bei mehreren Canonicals ignoriert Google die Angabe ggf. komplett.', priority: 'medium' });
    else if (normalizeUrl(p.canonical) !== normalizeUrl(p.final_url || p.url)) {
      const target = byUrl.get(p.canonical);
      if (target && target.status_code !== 200) add(p, { code: 'canonical_broken', element: '<link rel="canonical">', current_state: `${p.canonical} (Status ${target.status_code})`, problem: 'Canonical zeigt auf nicht erreichbare/weitergeleitete URL', recommendation: 'Canonical auf eine indexierbare URL mit Status 200 setzen.', reasoning: 'Ein defekter Canonical sendet widersprüchliche Signale.', priority: 'high' });
    }
    if (!p.lang) add(p, { code: 'lang_missing', element: '<html lang>', current_state: '(fehlt)', problem: 'Sprachattribut fehlt', recommendation: 'lang="de" (bzw. passende Sprache) am html-Element setzen.', reasoning: 'Hilft Suchmaschinen, Screenreadern und KI-Systemen bei der Spracherkennung.', priority: 'low' });
    if (p.has_viewport === false) add(p, { code: 'viewport_missing', element: 'meta viewport', current_state: '(fehlt)', problem: 'Viewport-Meta-Tag fehlt', recommendation: '<meta name="viewport" content="width=device-width, initial-scale=1"> ergänzen.', reasoning: 'Google indexiert mobil-first; ohne Viewport wird die Seite mobil schlecht dargestellt.', priority: 'medium' });
    if (p.indexable && (p.word_count || 0) < 250) add(p, { code: 'thin_content', element: 'Hauptinhalt', current_state: `${p.word_count || 0} Wörter`, problem: 'Wenig Inhalt (Thin Content)', recommendation: 'Inhalt um hilfreiche, eigenständige Informationen erweitern (z. B. Ablauf, Kosten, häufige Fragen) oder Seite mit verwandter Seite zusammenführen.', reasoning: 'Seiten mit sehr wenig Inhalt ranken selten und werden selten von KI-Systemen zitiert.', priority: p.depth != null && p.depth <= 1 ? 'medium' : 'low' });
    const sd = p.structured_data || [];
    if (sd.some(s => !s.valid)) add(p, { code: 'schema_invalid', element: 'JSON-LD', current_state: sd.filter(s => !s.valid).map(s => s.error).join('; '), problem: 'Ungültiges JSON-LD', recommendation: 'JSON-LD-Syntax korrigieren und mit dem Rich-Results-Test prüfen.', reasoning: 'Fehlerhafte strukturierte Daten werden ignoriert.', priority: 'medium' });
    else if (!sd.length && p.depth === 0) add(p, { code: 'schema_missing_home', element: 'Strukturierte Daten', current_state: '(keine)', problem: 'Startseite ohne strukturierte Daten', recommendation: 'Organization bzw. LocalBusiness (inkl. Adresse, Telefon, Öffnungszeiten, sameAs) als JSON-LD ergänzen.', reasoning: 'Strukturierte Daten stärken Entitätsverständnis, Rich Results und KI-Zitierfähigkeit.', priority: 'medium' });
    const noAlt = p.images_no_alt || [];
    if (noAlt.length) add(p, { code: 'img_alt_missing', element: `${noAlt.length} Bild(er) ohne alt-Attribut`, current_state: noAlt.slice(0, 5).join('\n'), problem: 'Bilder ohne Alternativtext', recommendation: 'Für inhaltlich relevante Bilder beschreibende Alt-Texte ergänzen; rein dekorative Bilder mit alt="" kennzeichnen.', reasoning: 'Alt-Texte verbessern Barrierefreiheit und Bildersuche.', priority: noAlt.length > 5 ? 'medium' : 'low' });
    const brokenInt = (p.links || []).filter(l => l.internal && l.status && l.status >= 400);
    for (const l of brokenInt.slice(0, 10)) add(p, { code: 'broken_internal_link', element: `Link „${short(l.text || '(ohne Text)', 60)}“ → ${l.href}`, current_state: `Ziel liefert Status ${l.status}`, problem: 'Defekter interner Link', recommendation: 'Link auf eine erreichbare Ziel-URL ändern oder entfernen.', reasoning: 'Defekte Links schaden Nutzerführung und Crawlbarkeit.', priority: 'high', fingerprint: fp('broken_internal_link', p.url, l.href) });
    const brokenExt = (p.links || []).filter(l => !l.internal && l.status && (l.status >= 400 && l.status !== 429 && l.status !== 403));
    for (const l of brokenExt.slice(0, 10)) add(p, { code: 'broken_external_link', element: `Link „${short(l.text || '(ohne Text)', 60)}“ → ${l.href}`, current_state: `Ziel liefert Status ${l.status}`, problem: 'Defekter externer Link', recommendation: 'Externen Link aktualisieren oder entfernen.', reasoning: 'Verweise auf nicht existierende Seiten wirken ungepflegt.', priority: 'low', fingerprint: fp('broken_external_link', p.url, l.href) });
    const toRedirect = (p.links || []).filter(l => l.internal && l.status >= 300 && l.status < 400);
    if (toRedirect.length) add(p, { code: 'link_to_redirect', element: `${toRedirect.length} interne Links auf Weiterleitungen`, current_state: toRedirect.slice(0, 5).map(l => l.href).join('\n'), problem: 'Interne Links zeigen auf weitergeleitete URLs', recommendation: 'Interne Links direkt auf die finale Ziel-URL setzen.', reasoning: 'Spart Weiterleitungen und Crawl-Budget.', priority: 'low' });
    const httpLinks = (p.links || []).filter(l => l.internal && l.href.startsWith('http://') && (p.final_url || p.url).startsWith('https://'));
    if (httpLinks.length) add(p, { code: 'http_links', element: `${httpLinks.length} interne http://-Links`, current_state: httpLinks.slice(0, 5).map(l => l.href).join('\n'), problem: 'Interne Links ohne HTTPS', recommendation: 'Interne Links auf https:// umstellen.', reasoning: 'Vermeidet unnötige Weiterleitungen und Mixed-Content-Hinweise.', priority: 'low' });
  }

  // Doppelte Titles/Descriptions
  for (const [, list] of titleMap) if (list.length > 1) for (const p of list) add(p, { code: 'title_duplicate', element: '<title>', current_state: `„${p.title}“ – auch auf: ${list.filter(x => x !== p).slice(0, 3).map(x => x.url).join(', ')}`, problem: `Title auf ${list.length} Seiten identisch`, recommendation: 'Einen eindeutigen Title formulieren, der das spezifische Thema dieser Seite beschreibt.', reasoning: 'Doppelte Titles erschweren Google die Unterscheidung der Seiten und fördern Kannibalisierung.', priority: 'medium' });
  for (const [, list] of descMap) if (list.length > 1) for (const p of list) add(p, { code: 'desc_duplicate', element: 'meta description', current_state: `${short(p.meta_description, 100)} – auch auf ${list.length - 1} weiteren Seiten`, problem: 'Doppelte Meta-Description', recommendation: 'Seitenindividuelle Beschreibung verfassen.', reasoning: 'Individuelle Snippets erhöhen die Klickrate.', priority: 'low' });

  // Duplicate Content (exakt & nahezu)
  const hashGroups = new Map();
  for (const p of indexable) if (p.text_hash && (p.word_count || 0) > 50) hashGroups.set(p.text_hash, [...(hashGroups.get(p.text_hash) || []), p]);
  const dupReported = new Set();
  for (const [, list] of hashGroups) if (list.length > 1) for (const p of list) { dupReported.add(p.url); add(p, { code: 'duplicate_content', element: 'Hauptinhalt', current_state: `Identischer Text auf: ${list.filter(x => x !== p).slice(0, 4).map(x => x.url).join(', ')}`, problem: 'Duplicate Content (identischer Inhalt)', recommendation: 'Inhalte zusammenführen und per 301 weiterleiten, per Canonical auf die Hauptversion verweisen oder Inhalte klar differenzieren.', reasoning: 'Doppelte Inhalte konkurrieren miteinander und verteilen Rankingsignale.', priority: 'high' }); }
  const sh = indexable.filter(p => p.simhash && !dupReported.has(p.url)).slice(0, 1500);
  for (let i = 0; i < sh.length; i++) for (let j = i + 1; j < sh.length; j++) {
    if (hamming(sh[i].simhash, sh[j].simhash) <= 3) {
      add(sh[i], { code: 'near_duplicate', element: 'Hauptinhalt', current_state: `Sehr ähnlicher Text wie ${sh[j].url}`, problem: 'Nahezu doppelter Inhalt', recommendation: `Inhalte von ${sh[i].url} und ${sh[j].url} klarer differenzieren (eigene Schwerpunkte, Beispiele, lokale Bezüge) oder zusammenführen.`, reasoning: 'Sehr ähnliche Seiten werden häufig als Duplikat gewertet; nur eine rankt.', priority: 'medium', fingerprint: fp('near_duplicate', sh[i].url, sh[j].url) });
    }
  }

  // Verwaiste Seiten (in Sitemap, aber nicht intern verlinkt)
  for (const p of indexable) if (p.in_sitemap && p.depth == null && !linkedFrom[p.url]) add(p, { code: 'orphan_page', element: 'Interne Verlinkung', current_state: 'Nur über Sitemap auffindbar, keine internen Links gefunden', problem: 'Verwaiste Seite', recommendation: 'Seite aus thematisch passenden Seiten bzw. der Navigation intern verlinken.', reasoning: 'Ohne interne Links erhält die Seite kaum Linkkraft und wird selten gecrawlt.', priority: 'medium' });

  // Tiefe Seiten
  for (const p of indexable) if (p.depth != null && p.depth > 4) add(p, { code: 'deep_page', element: 'Klicktiefe', current_state: `${p.depth} Klicks von der Startseite`, problem: 'Seite liegt sehr tief in der Struktur', recommendation: 'Seite über Navigation, Hub-Seiten oder Kontextlinks näher an die Startseite bringen.', reasoning: 'Tiefe Seiten werden seltener gecrawlt und gewichtet.', priority: 'low' });

  // robots.txt / Sitemap global
  if (crawl.stats?.robotsStatus !== 200) add(null, { url: null, code: 'robots_missing', element: '/robots.txt', current_state: `Status ${crawl.stats?.robotsStatus ?? 'nicht erreichbar'}`, problem: 'robots.txt fehlt oder nicht erreichbar', recommendation: 'robots.txt mit Sitemap-Verweis anlegen.', reasoning: 'Die robots.txt steuert Crawler und verweist auf Sitemaps.', priority: 'low' });
  if (!(crawl.sitemaps || []).length) add(null, { url: null, code: 'sitemap_missing', element: 'XML-Sitemap', current_state: 'Keine Sitemap gefunden (robots.txt, /sitemap.xml, /sitemap_index.xml, /wp-sitemap.xml)', problem: 'Keine XML-Sitemap gefunden', recommendation: 'XML-Sitemap erzeugen und in robots.txt referenzieren.', reasoning: 'Sitemaps beschleunigen die Erfassung neuer und geänderter Seiten.', priority: 'medium' });
  else if (crawl.robots_txt && !/sitemap:/i.test(crawl.robots_txt)) add(null, { url: null, code: 'sitemap_not_in_robots', element: '/robots.txt', current_state: 'Kein Sitemap-Eintrag', problem: 'Sitemap nicht in robots.txt referenziert', recommendation: `Zeile „Sitemap: ${crawl.sitemaps[0].url}“ in robots.txt ergänzen.`, reasoning: 'Erleichtert allen Suchmaschinen das Auffinden der Sitemap.', priority: 'low' });
  if (crawl.robots_txt && /^\s*disallow:\s*\/\s*$/im.test(crawl.robots_txt)) {
    // Nur melden, wenn Googlebot/* betroffen
    const homepage = pages.find(p => p.depth === 0);
    if (homepage?.robots_blocked) add(null, { url: null, code: 'robots_disallow_all', element: '/robots.txt', current_state: 'Disallow: /', problem: 'Gesamte Website per robots.txt gesperrt', recommendation: 'Disallow: / entfernen (häufig Überbleibsel aus der Entwicklungsphase).', reasoning: 'Die Website kann nicht gecrawlt werden.', priority: 'high' });
  }
  const homepage = pages.find(p => p.depth === 0);
  if (homepage && /noindex/i.test((homepage.meta_robots || '') + (homepage.x_robots_tag || ''))) add(homepage, { code: 'home_noindex', element: 'meta robots', current_state: homepage.meta_robots || homepage.x_robots_tag, problem: 'Startseite steht auf noindex', recommendation: 'noindex entfernen (z. B. WordPress: Einstellungen → Lesen → „Suchmaschinen davon abhalten…“ deaktivieren).', reasoning: 'Die Startseite wird sonst aus dem Index entfernt.', priority: 'high' });

  // --- Keyword-bezogene Aufgaben ---
  const kwTasks = await keywordTasks(siteId, keywords, indexable);
  tasks.push(...kwTasks);

  const res = await upsertTasks(siteId, 'seo', tasks);
  return { ...res, pages: pages.length };
}

const norm = s => (s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
export function containsKeyword(text, kw) {
  const t = norm(text);
  const toks = norm(kw).split(/\s+/).filter(w => w.length > 2);
  return toks.length > 0 && toks.every(w => t.includes(w.replace(/(en|e|n|s)$/, '')));
}

async function keywordTasks(siteId, keywords, indexable) {
  const tasks = [];
  const byUrl = new Map(indexable.map(p => [normalizeUrl(p.url), p]));
  for (const k of keywords) {
    const vol = k.search_volume || 0;
    const imp = Math.min(60, Math.round(Math.log10(vol + 1) * 20));
    const url = k.target_url || k.last_url;
    const page = url ? byUrl.get(normalizeUrl(url)) : null;
    if (page) {
      if (!containsKeyword(page.title, k.keyword)) tasks.push({ url: page.url, importance: imp, code: 'kw_not_in_title', keyword: k.keyword, element: '<title>', current_state: page.title || '(leer)', problem: `Keyword „${k.keyword}“ nicht im Title der rankenden/zugeordneten Seite`, recommendation: `Begriff „${k.keyword}“ (oder nahe Variante) möglichst weit vorne in den Title aufnehmen.`, reasoning: `Die Seite ist ${k.last_position ? 'auf Position ' + k.last_position + ' ' : ''}dem Keyword zugeordnet; der Title ist ein starkes Relevanzsignal.${vol ? ' Geschätztes Suchvolumen: ' + vol + '/Monat.' : ''}`, priority: vol > 200 ? 'high' : 'medium' });
      if (!(page.h1 || []).some(h => containsKeyword(h, k.keyword))) tasks.push({ url: page.url, importance: imp, code: 'kw_not_in_h1', keyword: k.keyword, element: '<h1>', current_state: (page.h1 || []).join(' | ') || '(keine H1)', problem: `Keyword „${k.keyword}“ nicht in der H1`, recommendation: `Hauptüberschrift so formulieren, dass „${k.keyword}“ thematisch klar enthalten ist.`, reasoning: 'H1 und Title sollten das Kernthema der Seite konsistent benennen.', priority: 'medium' });
      if (page.meta_description && !containsKeyword(page.meta_description, k.keyword)) tasks.push({ url: page.url, importance: imp - 10, code: 'kw_not_in_desc', keyword: k.keyword, element: 'meta description', current_state: page.meta_description, problem: `Keyword „${k.keyword}“ nicht in der Meta-Description`, recommendation: 'Keyword natürlich in die Description einbauen (wird im Snippet fett hervorgehoben).', reasoning: 'Hervorgehobene Begriffe im Snippet erhöhen die Klickrate.', priority: 'low' });
    }
    if (k.last_position && k.last_position >= 4 && k.last_position <= 20 && url) tasks.push({ url, importance: imp + 20, code: 'striking_distance', keyword: k.keyword, element: 'Seiteninhalt', current_state: `Position ${k.last_position}${vol ? ', ca. ' + vol + ' Suchen/Monat (Schätzwert)' : ''}`, problem: k.last_position <= 10 ? 'Ranking knapp unter den Top 3' : 'Ranking auf Seite 2 – knapp außerhalb der Top 10', recommendation: `Seite für „${k.keyword}“ gezielt stärken: Inhalt zur Suchintention vertiefen, interne Links mit passendem Ankertext von starken Seiten setzen, Title/H1 schärfen.`, reasoning: 'Keywords in Reichweite der Top-Positionen bringen mit vergleichsweise geringem Aufwand den größten Traffic-Zuwachs.', priority: k.last_position <= 10 && vol > 100 ? 'high' : 'medium' });
    if (!url && k.last_checked && !k.last_position) {
      const candidates = indexable.filter(p => containsKeyword(`${p.title} ${(p.h1 || []).join(' ')}`, k.keyword));
      tasks.push({ url: candidates[0]?.url || null, importance: imp, code: 'kw_no_ranking', keyword: k.keyword, element: candidates[0] ? 'Seite mit passendem Thema' : 'Fehlende Zielseite', current_state: `Nicht in den Top ${k.rank_depth || 20} gefunden`, problem: `Keine Rankingposition für „${k.keyword}“`, recommendation: candidates[0] ? `Seite ${candidates[0].url} als Zielseite festlegen und inhaltlich auf „${k.keyword}“ ausrichten.` : `Eigene Zielseite für „${k.keyword}“ erstellen oder bestehende Seite erweitern.`, reasoning: 'Ohne klar zugeordnete Zielseite fehlt Google ein eindeutiges Relevanzsignal.', priority: vol > 200 ? 'medium' : 'low' });
    }
  }
  // Keyword-Kannibalisierung: mehrere eigene URLs ranken (aktuell oder in den letzten Checks)
  const cann = await many(`SELECT k.id, k.keyword, k.search_volume, array_agg(DISTINCT u) AS urls
    FROM keywords k JOIN rank_checks rc ON rc.keyword_id=k.id AND rc.status='complete' AND rc.created_at > now() - interval '60 days',
    LATERAL jsonb_array_elements_text(COALESCE(rc.ranking_urls,'[]'::jsonb)) u
    WHERE k.site_id=$1 GROUP BY k.id HAVING COUNT(DISTINCT u) > 1`, [siteId]);
  for (const c of cann) tasks.push({ url: c.urls[0], importance: 40, code: 'cannibalization', keyword: c.keyword, element: 'Mehrere rankende URLs', current_state: c.urls.join('\n'), problem: `Keyword-Kannibalisierung bei „${c.keyword}“`, recommendation: 'Eine Hauptseite festlegen; die anderen Seiten auf Neben-Themen ausrichten, per Canonical/301 zusammenführen und interne Links auf die Hauptseite bündeln.', reasoning: 'Wechselnde oder mehrere rankende URLs teilen Signale auf und verhindern stabile Top-Positionen.', priority: 'high', fingerprint: fp('cannibalization', c.keyword) });
  // Onpage-Kannibalisierung: Keyword im Title mehrerer indexierbarer Seiten
  for (const k of keywords) {
    const hits = indexable.filter(p => containsKeyword(p.title, k.keyword));
    if (hits.length >= 3 && !cann.some(c => c.id === k.id)) tasks.push({ url: hits[0].url, importance: 20, code: 'cannibalization_onpage', keyword: k.keyword, element: '<title> mehrerer Seiten', current_state: hits.slice(0, 6).map(p => `${p.url} – ${p.title}`).join('\n'), problem: `${hits.length} Seiten zielen im Title auf „${k.keyword}“`, recommendation: 'Hauptseite für das Keyword bestimmen; Titles der übrigen Seiten auf deren spezifisches Unterthema ausrichten.', reasoning: 'Mehrere gleich ausgerichtete Seiten können sich gegenseitig Konkurrenz machen (potenzielle Kannibalisierung).', priority: 'low', fingerprint: fp('cannibalization_onpage', k.keyword) });
  }
  return tasks;
}
