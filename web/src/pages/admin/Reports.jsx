import { Printer, Download } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite } from '../../components/common.jsx';
import { Badge, Button, LoadingRows, PageHeader, Panel, TestBadge, ErrorBox } from '../../components/ui.jsx';
import { date, dateTime, num, PRIORITY, path, PROVIDER_LABEL, MODE } from '../../lib/format.js';

export default function Reports() {
  const { site } = useWorkspace();
  const { data: r, loading, error, reload } = useApi(site ? `/api/sites/${site.id}/report` : null);
  if (!site) return <NoSite />;
  const anyTest = r?.visibility?.some(v => v.is_test) || r?.keywords?.some(k => k.volume_source === 'test');
  return (
    <>
      <div className="no-print"><PageHeader crumbs={[{ label: 'Verwaltung' }, { label: 'Berichte' }]} title="Berichte" description="Druckfertiger Statusbericht je Website (Drucken → als PDF speichern)."
        actions={<><a href={`/api/tasks/export.csv?siteId=${site.id}`}><Button icon={Download}>Aufgaben als CSV</Button></a><Button variant="primary" icon={Printer} onClick={() => window.print()}>Drucken / PDF</Button></>} /></div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !r ? <LoadingRows /> : r && (
        <article className="card mx-auto max-w-4xl space-y-6 p-8 print:border-0 print:p-0">
          <header className="border-b border-zinc-200 pb-4 dark:border-zinc-800">
            <div className="text-xs uppercase tracking-wider muted">SEO- & GEO-Statusbericht</div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{r.site.name}</h1>
            <div className="text-[13px] muted">{r.client} · {r.site.url} · erstellt am {dateTime(r.generated_at)}</div>
            {anyTest && <div className="mt-2"><TestBadge label="Enthält Testdaten – keine echten Messwerte" /></div>}
          </header>
          <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div><div className="text-xs muted">Gecrawlte Seiten</div><div className="text-xl font-semibold">{num(r.crawl?.pages_crawled)}</div><div className="text-[11px] muted">{date(r.crawl?.finished_at)}</div></div>
            <div><div className="text-xs muted">Offene Aufgaben</div><div className="text-xl font-semibold">{num(r.tasks.length)}</div><div className="text-[11px] muted">{r.done30} in 30 Tagen erledigt</div></div>
            <div><div className="text-xs muted">IH-Sichtbarkeit</div><div className="text-xl font-semibold">{num(r.visibility.at(-1)?.value)}</div><div className="text-[11px] muted">eigener Index, Schätzwert</div></div>
            <div><div className="text-xs muted">GEO-Score</div><div className="text-xl font-semibold">{r.geoAudit?.score ?? '–'}/100</div><div className="text-[11px] muted">heuristisch</div></div>
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold">Rankings ({r.keywords.length} Keywords)</h2>
            <table className="w-full text-[12px]"><thead><tr className="border-b text-left muted"><th className="py-1 font-medium">Keyword</th><th className="py-1 text-right font-medium">Position</th><th className="py-1 text-right font-medium">Suchvolumen*</th><th className="py-1 pl-3 font-medium">URL</th></tr></thead>
              <tbody>{r.keywords.slice(0, 40).map(k => <tr key={k.keyword} className="border-b border-zinc-100 dark:border-zinc-800"><td className="py-1">{k.keyword}</td><td className="py-1 text-right tabular-nums">{k.last_position ?? '–'}</td><td className="py-1 text-right tabular-nums">{num(k.search_volume)}</td><td className="py-1 pl-3 font-mono text-[11px]">{k.last_url ? path(k.last_url) : '–'}</td></tr>)}</tbody></table>
            <p className="mt-1 text-[11px] muted">* Geschätztes monatliches Suchvolumen. {r.visibilityFormula}</p>
          </section>
          {r.geoAudit && <section>
            <h2 className="mb-2 text-sm font-semibold">GEO-Score nach Bereich</h2>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[12px] md:grid-cols-3">{Object.entries(r.geoAudit.categories || {}).map(([k, v]) => <div key={k} className="flex justify-between border-b border-zinc-100 py-1 dark:border-zinc-800"><span>{k}</span><span className="tabular-nums">{Math.round(v.points)}/{v.max}</span></div>)}</div>
            <p className="mt-1 text-[11px] muted">{r.geoDisclaimer}</p>
          </section>}
          {r.geoVis.length > 0 && <section>
            <h2 className="mb-2 text-sm font-semibold">KI-Sichtbarkeit (letzte 30 Tage)</h2>
            <table className="w-full text-[12px]"><tbody>{r.geoVis.map(g => <tr key={g.provider + g.mode} className="border-b border-zinc-100 dark:border-zinc-800"><td className="py-1">{PROVIDER_LABEL[g.provider]}</td><td className="py-1"><Badge tone={MODE[g.mode].tone}>{MODE[g.mode].label}</Badge></td><td className="py-1 text-right">{g.mentioned}/{g.answers} erwähnt</td><td className="py-1 text-right">{g.cited}/{g.answers} zitiert</td></tr>)}</tbody></table>
          </section>}
          <section>
            <h2 className="mb-2 text-sm font-semibold">Priorisierte Aufgaben (Top 30)</h2>
            <ol className="space-y-2 text-[12px]">{r.tasks.slice(0, 30).map((t, i) => <li key={i} className="border-b border-zinc-100 pb-2 dark:border-zinc-800"><div className="flex items-center gap-2"><Badge tone={PRIORITY[t.priority].tone}>{PRIORITY[t.priority].label}</Badge><Badge tone={t.module === 'seo' ? 'blue' : 'teal'}>{t.module.toUpperCase()}</Badge><strong>{t.problem}</strong></div><div className="mt-0.5 font-mono text-[11px] muted">{t.url ? path(t.url) : 'Website-weit'}{t.keyword ? ` · Keyword: ${t.keyword}` : ''}</div><div className="mt-0.5">{t.recommendation}</div></li>)}</ol>
          </section>
        </article>
      )}
    </>
  );
}
