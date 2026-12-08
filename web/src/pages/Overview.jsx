import { Link, useNavigate } from 'react-router-dom';
import { Building2, Plus, AlertTriangle } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { useWorkspace } from '../components/Workspace.jsx';
import { Badge, Button, DataTable, EmptyState, Meter, Notice, PageHeader, Panel, ScoreBadge, Stat, TestBadge, Tip, Dot } from '../components/ui.jsx';
import { ago, num, usd } from '../lib/format.js';

export function BudgetLine({ b, label }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs"><span className="muted">{label}</span><span className="tabular-nums">{usd(b.used, 3)} / {usd(b.budget, 2)}</span></div>
      <Meter value={b.used} max={b.budget || 1} tone={b.pct >= 100 ? 'bg-red-500' : b.pct >= 80 ? 'bg-amber-500' : b.pct >= 50 ? 'bg-amber-400' : 'bg-zinc-900 dark:bg-zinc-200'} />
    </div>
  );
}

export default function Overview() {
  const { data, loading, error, reload } = useApi('/api/overview', { poll: 30000 });
  const { setSiteId } = useWorkspace();
  const nav = useNavigate();
  const open = (s, to) => { setSiteId(s.id); nav(to); };
  const columns = [
    { key: 'name', label: 'Website', render: s => <div><div className="font-medium">{s.name}</div><div className="text-xs muted">{s.client_name} · {s.url.replace(/^https?:\/\//, '')}</div></div> },
    { key: 'last_crawl', label: 'Letzter Crawl', sort: s => s.last_crawl?.finished_at, render: s => s.last_crawl ? <span className="flex items-center gap-1.5 text-xs"><Dot tone={s.last_crawl.status === 'complete' ? 'green' : s.last_crawl.status === 'error' ? 'red' : 'amber'} />{s.last_crawl.status === 'complete' ? ago(s.last_crawl.finished_at) : s.last_crawl.status === 'error' ? 'Fehler' : 'läuft…'}</span> : <span className="text-xs muted">noch nie</span> },
    { key: 'seo_open', label: 'SEO offen', align: 'right', render: s => <button className="hover:underline" onClick={e => { e.stopPropagation(); open(s, '/seo/opportunities'); }}>{num(s.seo_open)}</button> },
    { key: 'geo_open', label: 'GEO offen', align: 'right', render: s => <button className="hover:underline" onClick={e => { e.stopPropagation(); open(s, '/geo/audit'); }}>{num(s.geo_open)}</button> },
    { key: 'high_open', label: 'Hoch', align: 'right', render: s => s.high_open ? <span className="font-medium text-red-600 dark:text-red-400">{s.high_open}</span> : '0', info: 'Offene Aufgaben mit hoher Priorität' },
    { key: 'keywords', label: 'Keywords', align: 'right' },
    { key: 'visibility', label: 'IH-Sichtbarkeit', align: 'right', sort: s => s.visibility?.value, info: 'Eigener projektbezogener Sichtbarkeitswert (Schätzwert, nicht Sistrix).', render: s => s.visibility ? <span className="inline-flex items-center gap-1">{num(s.visibility.value)}{s.visibility.is_test && <TestBadge label="Test" />}</span> : '–' },
    { key: 'geo_score', label: 'GEO-Score', align: 'right', render: s => <ScoreBadge score={s.geo_score} />, info: 'Heuristischer GEO-Score 0–100 (Eignung für KI-Antworten, keine gemessene Sichtbarkeit).' },
    { key: 'wp', label: 'WP', sort: s => !!s.wp_connected_at, render: s => s.wp_connected_at ? <Tip content={`Letzte Synchronisierung: ${ago(s.wp_last_sync)}`}><Badge tone="green">verbunden</Badge></Tip> : <span className="text-xs muted">–</span> }
  ];
  return (
    <>
      <PageHeader crumbs={[{ label: 'Workspace' }, { label: 'Übersicht' }]} title="Übersicht" description="Alle Kundenprojekte mit Status von SEO- und GEO-Analyse auf einen Blick."
        actions={<Link to="/clients"><Button icon={Plus} variant="primary">Kunde / Website</Button></Link>} />
      {data?.dfsMode === 'test' && <Notice tone="red" className="mb-4">Der DataForSEO-Testmodus ist aktiv. Rankings, Suchvolumen und KI-Antworten sind generierte Testdaten und als solche gekennzeichnet.</Notice>}
      {data && (data.budget.seo.pct >= 80) && <Notice tone={data.budget.seo.pct >= 100 ? 'red' : 'amber'} icon={AlertTriangle} className="mb-4">API-Budget SEO: {data.budget.seo.pct} % verbraucht{data.budget.seo.pct >= 100 ? ' – neue kostenpflichtige Abfragen sind gesperrt.' : '.'} <Link to="/costs" className="underline">Details</Link></Notice>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Kunden" value={data ? num(data.counts.clients) : '…'} />
        <Stat label="Websites" value={data ? num(data.counts.sites) : '…'} />
        <Stat label="Offene Aufgaben" value={data ? num(data.counts.open_tasks) : '…'} />
        <Stat label="Getrackte Keywords" value={data ? num(data.counts.keywords) : '…'} />
        <div className="card col-span-2 space-y-2 px-3.5 py-3 lg:col-span-1">
          {data ? <><BudgetLine b={data.budget.seo} label="API-Budget SEO" /><BudgetLine b={data.budget.geo} label="API-Budget GEO" /></> : <span className="text-xs muted">…</span>}
        </div>
      </div>
      <Panel title="Kundenprojekte" bodyClass="">
        <DataTable rows={data?.sites} columns={columns} loading={loading} error={error} onRetry={reload} searchKeys={['name', 'client_name', 'url']} onRowClick={s => open(s, '/seo')}
          empty={<EmptyState icon={Building2} title="Noch keine Kundenprojekte" action={<Link to="/clients"><Button variant="primary" icon={Plus}>Ersten Kunden anlegen</Button></Link>}>Lege einen Kunden mit seiner Website an und starte den ersten Crawl – ganz ohne WordPress-Plugin.</EmptyState>} />
      </Panel>
    </>
  );
}
