import { useEffect, useRef } from 'react';
import { Play, Loader2 } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { post } from '../lib/api.js';
import { Button, Tip, useToast, Dot } from './ui.jsx';
import { ago } from '../lib/format.js';

/** Zeigt Crawl-Status und startet neue Crawls; ruft onDone nach Abschluss auf. */
export default function CrawlControl({ siteId, onDone }) {
  const { data, reload } = useApi(siteId ? `/api/sites/${siteId}/crawls` : null);
  const last = data?.[0];
  const running = last && ['queued', 'running'].includes(last.status);
  const toast = useToast();
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => { await reload(true); }, 3000);
    return () => clearInterval(t);
  }, [running, reload]);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) onDone?.();
    wasRunning.current = !!running;
  }, [running]); // eslint-disable-line
  const start = async () => {
    try { await post(`/api/sites/${siteId}/crawl`); toast('Crawl gestartet – Audit läuft automatisch im Anschluss'); reload(true); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="flex items-center gap-2">
      {last && (
        <Tip content={last.status === 'error' ? `Fehler: ${last.error}` : last.stats?.limitReached ? 'Seitenlimit erreicht – weitere URLs wurden nicht gecrawlt. Limit in den Website-Einstellungen erhöhen.' : `${last.pages_crawled} Seiten gecrawlt`}>
          <span className="flex items-center gap-1.5 text-xs muted">
            {running ? <Loader2 className="size-3 animate-spin" /> : <Dot tone={last.status === 'complete' ? 'green' : 'red'} />}
            {running ? `Crawl läuft… ${last.pages_crawled || 0} Seiten` : last.status === 'complete' ? `Crawl ${ago(last.finished_at)} · ${last.pages_crawled} Seiten` : 'Crawl fehlgeschlagen'}
          </span>
        </Tip>
      )}
      <Button icon={Play} variant="primary" onClick={start} disabled={running}>{last ? 'Neu crawlen' : 'Ersten Crawl starten'}</Button>
    </div>
  );
}
