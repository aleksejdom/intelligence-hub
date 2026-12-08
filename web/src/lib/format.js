const nf = new Intl.NumberFormat('de-DE');
const df = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });
const dtf = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

export const num = n => (n == null || Number.isNaN(n) ? '–' : nf.format(n));
export const usd = (n, d = 4) => (n == null ? '–' : `${Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: d })} $`);
export const date = d => (d ? df.format(new Date(d)) : '–');
export const dateTime = d => (d ? dtf.format(new Date(d)) : '–');
export function ago(d) {
  if (!d) return '–';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  if (s < 86400 * 30) return `vor ${Math.floor(s / 86400)} Tg.`;
  return date(d);
}
export const path = u => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return u || ''; } };
export const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || ''; } };

export const PRIORITY = { high: { label: 'Hoch', tone: 'red' }, medium: { label: 'Mittel', tone: 'amber' }, low: { label: 'Niedrig', tone: 'zinc' } };
export const STATUS = { open: { label: 'Offen', tone: 'blue' }, in_progress: { label: 'In Arbeit', tone: 'violet' }, done: { label: 'Erledigt', tone: 'green' }, ignored: { label: 'Ignoriert', tone: 'zinc' } };
export const MODE = {
  observed: { label: 'Beobachtet', tone: 'green', tip: 'Echte Beobachtung der Plattform-Ausgabe (z. B. AI Overview im Google-SERP).' },
  api_simulated: { label: 'API-Antwort', tone: 'amber', tip: 'Antwort eines Modells über die API. Simuliert – nicht identisch mit der Ausgabe in der Plattform-Oberfläche.' },
  manual_import: { label: 'Manuell erfasst', tone: 'blue', tip: 'Von dir manuell erfasste echte Beobachtung.' },
  test: { label: 'Testdaten', tone: 'red', tip: 'Generierte Testdaten – keine Messung.' }
};
export const PROVIDER_LABEL = { chatgpt: 'ChatGPT', google_ai_overview: 'Google AI Overviews', gemini: 'Gemini', perplexity: 'Perplexity', copilot: 'Copilot' };
