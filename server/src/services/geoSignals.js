// Seitenbezogene GEO-Signale (heuristisch, transparent nachvollziehbar)
const STOP = new Set('und oder der die das den dem des ein eine einer eines einem für mit von zu im in am an auf aus bei ist sind wird werden wie was wer wann wo warum nicht auch als nach über unter vor sie wir ihr ich du es sich so nur noch mehr sehr kann können hier dort the and for with you your are this that from have has will our'.split(' '));

export function topTerms(text, n = 25) {
  const counts = new Map();
  for (const w of text.toLowerCase().match(/[a-zäöüß][a-zäöüß-]{3,}/g) || []) {
    if (STOP.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, n).map(([t, c]) => ({ t, c }));
}

export function analyzeGeoPage($, { mainText, headings, schemaTypes, sd, links }) {
  const paragraphs = [];
  $('p').each((_, el) => { const t = $(el).text().replace(/\s+/g, ' ').trim(); if (t.length > 30) paragraphs.push(t); });
  const words = p => p.split(' ').length;
  // "Zitierfähige" Absätze: eigenständig, 25–90 Wörter, enthalten eine Aussage (Verb-artige Muster / Zahlen)
  const quotable = paragraphs.filter(p => words(p) >= 25 && words(p) <= 90).length;
  const longParas = paragraphs.filter(p => words(p) > 150).length;
  const questionHeadings = headings.filter(h => /\?$|^(wie|was|wann|welche|warum|wo|wer|wieso|kann|muss|how|what|why|when)\b/i.test(h.text)).length;
  const lists = $('ul li, ol li').length;
  const tables = $('table').length;
  const numbers = (mainText.match(/\b\d+([.,]\d+)?\s?(%|prozent|euro|€|jahre|minuten|stunden|tage|mg|kg|km)\b/gi) || []).length;
  const typeStr = schemaTypes.join(',').toLowerCase();
  const hasFaq = /faqpage|qapage/.test(typeStr) || $('details summary').length >= 2;
  const metaAuthor = $('meta[name="author" i]').attr('content') || null;
  const schemaAuthor = sd.some(s => s.data && (s.data.author || s.data.creator));
  const relAuthor = $('a[rel~="author"], [itemprop="author"], .author, .byline').length > 0;
  const modified = $('meta[property="article:modified_time"]').attr('content') || $('meta[property="article:published_time"]').attr('content')
    || sd.map(s => s.data?.dateModified || s.data?.datePublished).find(Boolean) || $('time[datetime]').attr('datetime') || null;
  const orgSchema = /organization|localbusiness|medical|dentist|physician|store|restaurant|corporation|professionalservice|legalservice/.test(typeStr);
  const sameAs = sd.some(s => s.data && s.data.sameAs);
  const personSchema = /person/.test(typeStr);
  const address = /postaladdress/.test(JSON.stringify(sd.map(s => s.data || {})).toLowerCase()) || $('address').length > 0;
  const phone = $('a[href^="tel:"]').length > 0;
  const extRefs = links.filter(l => !l.internal && !/facebook|instagram|twitter|x\.com|linkedin|youtube|tiktok|google\.[a-z]+\/maps|wa\.me|whatsapp/i.test(l.href)).length;
  const breadcrumbs = /breadcrumblist/.test(typeStr) || $('[aria-label*="breadcrumb" i], .breadcrumb, .breadcrumbs').length > 0;
  return {
    paragraphs: paragraphs.length, quotable, longParas, questionHeadings, lists, tables, numbers, hasFaq,
    author: !!(metaAuthor || schemaAuthor || relAuthor), authorName: metaAuthor, modified, orgSchema, sameAs, personSchema, address, phone,
    extRefs, breadcrumbs, terms: topTerms(mainText)
  };
}
