// Austauschbare Provider-Architektur für KI-Sichtbarkeit.
// mode:
//   observed       – echte Beobachtung der Plattform-Ausgabe (z. B. Google AI Overview im echten SERP)
//   api_simulated  – Antwort eines Modells über eine API; NICHT identisch mit der Plattform-Oberfläche
//   manual_import  – vom Nutzer manuell erfasste echte Beobachtung
//   test           – generierte Testdaten, niemals als Messung darstellen
import { one } from '../lib/db.js';
import * as dfs from './dataforseo.js';
import { storeObservation } from './geo.js';
import { enqueue } from '../jobs/queue.js';
import { getSetting } from './settings.js';

function collectTextAndLinks(node, out = { texts: [], links: [] }) {
  if (Array.isArray(node)) node.forEach(n => collectTextAndLinks(n, out));
  else if (node && typeof node === 'object') {
    if (typeof node.text === 'string') out.texts.push(node.text);
    if (typeof node.markdown === 'string' && !node.text) out.texts.push(node.markdown);
    if (typeof node.url === 'string' && /^https?:/.test(node.url)) out.links.push({ url: node.url, title: node.title || null, segment: node.text_fragment || null });
    for (const v of Object.values(node)) if (v && typeof v === 'object') collectTextAndLinks(v, out);
  }
  return out;
}

function llmProvider(id, label, path, model) {
  return {
    id, label, mode: 'api_simulated', paid: true, supportsSegments: true,
    note: `Antwort über die ${label}-API (DataForSEO AI Optimization). Entspricht nicht zwingend dem, was Nutzer in der ${label}-Oberfläche sehen.`,
    async run({ site, prompt }) {
      const body = [{ user_prompt: prompt.prompt, model_name: model, web_search: true, web_search_country_iso_code: 'DE' }];
      const { data, test } = await dfs.paid({ path, body, pool: 'geo', siteId: site.id, feature: `geo_${id}`, est: dfs.estimate('llm'),
        testData: () => testAnswer(site, prompt, label) });
      const res = data.tasks?.[0]?.result?.[0] || data;
      const { texts, links } = collectTextAndLinks(res);
      return storeObservation({ siteId: site.id, promptId: prompt.id, provider: id, mode: test ? 'test' : 'api_simulated', answer: texts.join('\n\n'), rawPayload: test ? { test: true } : res, citations: links });
    }
  };
}

function testAnswer(site, prompt, label) {
  const host = new URL(site.url).hostname;
  return { tasks: [{ result: [{ items: [{ sections: [
    { text: `[TESTDATEN – keine echte ${label}-Antwort] Zu „${prompt.prompt}“ werden häufig mehrere Anbieter genannt, z. B. ${site.brand_terms?.[0] || site.name} sowie wettbewerber-1.test.`, annotations: [{ url: `https://${host}/`, title: site.name }, { url: 'https://wettbewerber-1.test/ratgeber', title: 'Testquelle' }] }
  ] }] }] }] };
}

export const PROVIDERS = {
  chatgpt: llmProvider('chatgpt', 'ChatGPT', 'ai_optimization/chat_gpt/llm_responses/live', 'gpt-4o-mini'),
  gemini: llmProvider('gemini', 'Google Gemini', 'ai_optimization/gemini/llm_responses/live', 'gemini-2.0-flash'),
  perplexity: llmProvider('perplexity', 'Perplexity', 'ai_optimization/perplexity/llm_responses/live', 'sonar'),
  google_ai_overview: {
    id: 'google_ai_overview', label: 'Google AI Overviews', mode: 'observed', paid: true, supportsSegments: true,
    note: 'Echte Beobachtung: AI Overview im Google-Suchergebnis (DataForSEO SERP Advanced, Standard-Queue). Nicht jede Suchanfrage erzeugt eine AI Overview.',
    async run({ site, prompt }) {
      const body = [{ keyword: prompt.prompt, ...(site.location_name?.includes(',') ? { location_name: site.location_name } : { location_code: site.location_code }), language_code: site.language_code, device: site.device, depth: 10, load_async_ai_overview: true, tag: prompt.id }];
      const { data, test } = await dfs.paid({ path: 'serp/google/organic/task_post', body, pool: 'geo', siteId: site.id, feature: 'geo_google_ai_overview', est: dfs.estimate('serp_advanced', { depth: 10 }),
        testData: () => dfs.testPayload.serpTaskPost(1) });
      if (test) {
        const t = testAnswer(site, prompt, 'Google AI Overview');
        const { texts, links } = collectTextAndLinks(t);
        return storeObservation({ siteId: site.id, promptId: prompt.id, provider: 'google_ai_overview', mode: 'test', answer: texts.join('\n\n'), rawPayload: { test: true }, citations: links });
      }
      await enqueue('collect_ai_overview', { siteId: site.id, promptId: prompt.id, taskId: data.tasks?.[0]?.id, attempt: 0 }, { delaySec: 120 });
      return { queued: true };
    },
    async collect({ siteId, promptId, taskId }) {
      const data = await dfs.free('GET', `serp/google/organic/task_get/advanced/${encodeURIComponent(taskId)}`);
      const t = data.tasks?.[0];
      if (!t || t.status_code === 40602 || t.status_code === 40601 || !t.result) return { ready: false };
      const items = t.result[0]?.items || [];
      const aio = items.find(i => i.type === 'ai_overview');
      if (!aio) return { ready: true, obs: await storeObservation({ siteId, promptId, provider: 'google_ai_overview', mode: 'observed', answer: '(Keine AI Overview für diese Suchanfrage ausgespielt)', rawPayload: { item_types: t.result[0]?.item_types } , citations: [] }) };
      const { texts, links } = collectTextAndLinks(aio);
      return { ready: true, obs: await storeObservation({ siteId, promptId, provider: 'google_ai_overview', mode: 'observed', answer: texts.join('\n\n'), rawPayload: aio, citations: links }) };
    }
  },
  copilot: {
    id: 'copilot', label: 'Microsoft Copilot', mode: 'manual_import', paid: false, supportsSegments: false,
    note: 'Keine offizielle API zur Abfrage verfügbar – nur manuelle Erfassung echter Beobachtungen.',
    async run() { throw Object.assign(new Error('Microsoft Copilot kann nicht automatisch abgefragt werden. Bitte Beobachtung manuell erfassen.'), { status: 400 }); }
  }
};

export async function providerStatus() {
  const enabled = await getSetting('geo_paid_enabled');
  const budget = Number(await getSetting('geo_budget_usd')) || 0;
  const m = await dfs.mode();
  return Object.values(PROVIDERS).map(p => ({
    id: p.id, label: p.label, mode: p.mode, paid: p.paid, note: p.note,
    available: !p.paid ? false : m === 'test' ? true : (enabled && budget > 0 && (m === 'live' || m === 'sandbox')),
    reason: !p.paid ? 'Nur manuelle Erfassung' : m === 'test' ? 'Testmodus aktiv (Testdaten)' : !enabled || budget <= 0 ? 'Kostenpflichtiges GEO-Monitoring nicht freigegeben' : m === 'unconfigured' ? 'DataForSEO nicht konfiguriert' : 'Bereit'
  }));
}

export async function runProvider(providerId, promptId) {
  const p = PROVIDERS[providerId];
  if (!p) throw Object.assign(new Error('Unbekannter Provider'), { status: 400 });
  const prompt = await one('SELECT * FROM geo_prompts WHERE id=$1', [promptId]);
  if (!prompt) throw Object.assign(new Error('Prompt nicht gefunden'), { status: 404 });
  const site = await one('SELECT * FROM sites WHERE id=$1', [prompt.site_id]);
  return p.run({ site, prompt });
}
