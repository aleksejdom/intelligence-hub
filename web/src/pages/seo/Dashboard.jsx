import { Link } from 'react-router-dom';
import { ScanSearch, ArrowRight } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import CrawlControl from '../../components/CrawlControl.jsx';
import { Badge, EmptyState, LineChart, PageHeader, Panel, Stat, TestBadge, LoadingRows, ErrorBox } from '../../components/ui.jsx';
import { num, date, PRIORITY, path } from '../../lib/format.js';

export default function SeoDashboard() {
  const { site } = useWorkspace();
  const sid = site?.id;
  const sum = useApi(sid ? `/api/sites/${sid}/seo/summary` : null);
  const kws = useApi(sid ? `/api/sites/${sid}/keywords` : null);
  const tasks = useApi(sid ? `/api/tasks?siteId=${sid}&module=seo&status=open,in_progress` : null);
  if (!site) return <NoSite />;
  const s = sum.data;
  const tracked = (kws.data || []).filter(k => k.tracked);
  const dist = [[1, 3, 'Top 3'], [4, 10, '4–10'], [11, 20, '11–20'], [21, 100, '21+']].map(([a, b, l]) => ({ l, n: tracked.filter(k => k.last_position >= a && k.last_position <= b).length }));
  const notRanking = tracked.filter(k => k.last_checked && !k.last_position).length;
  const anyTest = s?.visibility?.some(v => v.is_test);
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, null, 'SEO Dashboard')} title="SEO Dashboard" description={site.url} actions={<CrawlControl siteId={sid} onDone={() => { sum.reload(); tasks.reload(); }} />} />
      <ErrorBox error={sum.error} onRetry={sum.reload} className="mb-3" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Health-Score" value={s?.health ?? '–'} info="Vereinfachter technischer Zustand (0–100) aus Anzahl und Schwere offener SEO-Aufgaben je HTML-Seite." />
        <Stat label="Gecrawlte Seiten" value={num(s?.pageStats?.total)} sub={s?.crawl ? `am ${date(s.crawl.finished_at)}` : 'noch kein Crawl'} />
        <Stat label="Indexierbar" value={num(s?.pageStats?.indexable)} sub={s?.pageStats ? `${num(s.pageStats.non_indexable)} nicht indexierbar` : ''} />
        <Stat label="Fehler / Weiterleitungen" value={s?.pageStats ? `${num(s.pageStats.errors)} / ${num(s.pageStats.redirects)}` : '–'} tone={s?.pageStats?.errors ? 'red' : undefined} />
        <Stat label="Offene Aufgaben" value={num(tasks.data?.length)} sub={tasks.data ? `${tasks.data.filter(t => t.priority === 'high').length} mit hoher Priorität` : ''} />
        <Stat label="IH-Sichtbarkeit" value={s?.visibility?.length ? num(s.visibility.at(-1).value) : '–'} info={s?.visibilityFormula} sub={anyTest ? <TestBadge /> : 'Schätzwert'} />
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Panel title="Sichtbarkeitsverlauf" info={s?.visibilityFormula} className="lg:col-span-2">
          {sum.loading && !s ? <LoadingRows rows={4} /> : <LineChart series={[{ name: 'IH-Sichtbarkeit', color: '#2563eb', points: (s?.visibility || []).map(v => ({ x: date(v.day), y: v.value })) }]} format={v => num(v)} />}
        </Panel>
        <Panel title="Rankingverteilung" info="Aktuelle Positionen der getrackten Keywords (letzte Messung).">
          {!tracked.length ? <EmptyState title="Keine getrackten Keywords" action={<Link to="/seo/keywords" className="text-xs underline">Keywords hinzufügen</Link>} /> : (
            <div className="space-y-2">
              {dist.map(d => (
                <div key={d.l} className="flex items-center gap-2 text-[13px]"><span className="w-12 text-xs muted">{d.l}</span>
                  <div className="h-5 flex-1 rounded bg-zinc-100 dark:bg-zinc-800"><div className="h-5 rounded bg-[var(--color-seo)]/80" style={{ width: `${tracked.length ? (d.n / tracked.length) * 100 : 0}%` }} /></div>
                  <span className="w-6 text-right tabular-nums">{d.n}</span></div>
              ))}
              <div className="pt-1 text-xs muted">{notRanking} ohne Ranking in den Top {site.rank_depth} · {tracked.filter(k => !k.last_checked).length} noch nicht geprüft</div>
            </div>
          )}
        </Panel>
        <Panel title="Häufigste Probleme" className="lg:col-span-2" actions={<Link to="/seo/audit" className="text-xs muted hover:underline">Zum Audit</Link>} bodyClass="">
          {!s?.issues?.length ? <EmptyState icon={ScanSearch} title={s?.crawl ? 'Keine offenen Probleme' : 'Noch kein Audit'}>{s?.crawl ? 'Sehr gut – derzeit wurden keine SEO-Probleme festgestellt.' : 'Starte den ersten Crawl, um den technischen SEO-Audit durchzuführen.'}</EmptyState> : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {s.issues.slice(0, 8).map(i => (
                <li key={i.code + i.problem} className="flex items-center gap-2 px-3.5 py-2 text-[13px]"><Badge tone={PRIORITY[i.priority].tone}>{PRIORITY[i.priority].label}</Badge><span className="flex-1">{i.problem}</span><span className="tabular-nums muted">{i.n}×</span></li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Nächste Schritte" actions={<Link to="/seo/opportunities" className="text-xs muted hover:underline">Alle</Link>} bodyClass="">
          {!tasks.data?.length ? <div className="px-3.5 py-4 text-[13px] muted">Keine offenen Aufgaben.</div> : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {tasks.data.slice(0, 6).map(t => (
                <li key={t.id} className="px-3.5 py-2"><Link to="/seo/opportunities" className="group block">
                  <div className="flex items-center gap-1.5 text-[13px]"><Badge tone={PRIORITY[t.priority].tone}>{PRIORITY[t.priority].label[0]}</Badge><span className="line-clamp-1 flex-1">{t.problem}</span><ArrowRight className="size-3 opacity-0 group-hover:opacity-100" /></div>
                  <div className="truncate font-mono text-[11px] muted">{t.url ? path(t.url) : 'Website-weit'}</div>
                </Link></li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
