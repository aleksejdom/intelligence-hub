import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, PaidAction, siteCrumbs } from '../../components/common.jsx';
import { Badge, DataTable, Delta, Drawer, EmptyState, ExternalUrl, LineChart, Notice, PageHeader, Panel, Position, Stat, TestBadge, LoadingRows, useToast } from '../../components/ui.jsx';
import { post } from '../../lib/api.js';
import { date, num } from '../../lib/format.js';

function SerpDrawer({ site, kw, onClose }) {
  const serp = useApi(kw ? `/api/sites/${site.id}/rankings/${kw.id}/serp` : null);
  const hist = useApi(kw ? `/api/sites/${site.id}/rankings?keywordId=${kw.id}` : null);
  return (
    <Drawer open={!!kw} onClose={onClose} title={kw ? `„${kw.keyword}“` : ''}>
      {kw && <>
        <h3 className="mb-1 text-xs font-medium uppercase tracking-wide muted">Rankinghistorie</h3>
        <div className="card mb-4 p-2">{hist.loading ? <LoadingRows rows={3} /> : <LineChart invert series={[{ name: 'Position', color: '#2563eb', points: (hist.data?.history || []).map(h => ({ x: date(h.created_at), y: h.position })) }]} />}</div>
        <h3 className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wide muted">Letztes Suchergebnis {serp.data?.is_test && <TestBadge />}</h3>
        {!serp.data ? <p className="text-[13px] muted">Noch keine Messung.</p> : (
          <ol className="card divide-y divide-zinc-100 dark:divide-zinc-800">
            {(serp.data.serp || []).map(r => (
              <li key={r.position + r.url} className={`flex gap-3 px-3 py-1.5 text-[13px] ${r.url === serp.data.ranking_url ? 'bg-blue-50 dark:bg-blue-950/30' : ''}`}>
                <span className="w-6 text-right tabular-nums muted">{r.position}</span>
                <div className="min-w-0"><div className="truncate">{r.title}</div><div className="truncate text-xs muted">{r.domain}</div></div>
              </li>
            ))}
          </ol>
        )}
      </>}
    </Drawer>
  );
}

export default function Rankings() {
  const { site } = useWorkspace();
  const [open, setOpen] = useState(null);
  const toast = useToast();
  const kws = useApi(site ? `/api/sites/${site.id}/keywords` : null);
  const r = useApi(site ? `/api/sites/${site.id}/rankings` : null, { poll: 20000 });
  const rows = useMemo(() => (kws.data || []).filter(k => k.tracked).map(k => {
    const h = (k.history || []).filter(x => x.position != null);
    const prev = h.length > 1 ? h[h.length - 2].position : null;
    return { ...k, prev, change: prev && k.last_position ? prev - k.last_position : null, test: (k.history || []).some(x => x.is_test) };
  }), [kws.data]);
  if (!site) return <NoSite />;
  const vis = r.data?.visibility || [];
  const last = vis.at(-1), before = vis.at(-2);
  const columns = [
    { key: 'keyword', label: 'Keyword', render: k => <span className="inline-flex items-center gap-1.5 font-medium">{k.keyword}{k.test && <TestBadge label="Test" />}</span> },
    { key: 'last_position', label: 'Position', align: 'right', sort: k => k.last_position ?? 999, render: k => <Position value={k.last_position} /> },
    { key: 'change', label: 'Veränderung', align: 'right', info: 'Positionsänderung zur vorherigen Messung (positiv = verbessert).', render: k => <Delta value={k.change} /> },
    { key: 'prev', label: 'Vorher', align: 'right', render: k => <Position value={k.prev} /> },
    { key: 'search_volume', label: 'Volumen', align: 'right', info: 'Schätzwert', render: k => num(k.search_volume) },
    { key: 'last_url', label: 'Rankende URL', className: 'max-w-[300px]', render: k => <ExternalUrl url={k.last_url} className="text-xs" /> },
    { key: 'last_checked', label: 'Gemessen', render: k => <span className="text-xs muted">{date(k.last_checked)}</span> }
  ];
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'SEO Intelligence', to: '/seo' }, 'Rankings')} title="Rankings"
        description={`Google-Positionen (${site.location_name.split(',')[0]}, ${site.device === 'mobile' ? 'mobil' : 'Desktop'}, Top ${site.rank_depth}) über die DataForSEO SERP API (Standard-Queue). ${site.rank_frequency === 'weekly' ? 'Automatisch wöchentlich.' : 'Nur manuelle Prüfung.'}`}
        actions={<PaidAction siteId={site.id} action="rank_check" icon={RefreshCw} label="Jetzt prüfen" variant="primary" onRun={async () => { const x = await post(`/api/sites/${site.id}/rankings/check`); toast(`${x.queued} Abfragen eingeplant`); r.reload(); }} />} />
      {r.data?.pending > 0 && <Notice className="mb-3">{r.data.pending} Abfrage(n) in der DataForSEO-Warteschlange – Ergebnisse werden automatisch abgeholt (meist innerhalb weniger Minuten).</Notice>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="IH-Sichtbarkeit" value={last ? num(last.value) : '–'} info={r.data?.formula} sub={last?.is_test ? <TestBadge /> : before ? <Delta value={Math.round((last.value - before.value) * 100) / 100} /> : 'eigener Index · Schätzwert'} />
        <Stat label="Top 3" value={num(last?.top3)} />
        <Stat label="Top 10" value={num(last?.top10)} />
        <Stat label="Top 20" value={num(last?.top20)} />
        <Stat label="Getrackt" value={num(rows.length)} />
      </div>
      <Panel title="Sichtbarkeitsverlauf" info={r.data?.formula} className="mb-3">
        <LineChart series={[{ name: 'IH-Sichtbarkeit', color: '#2563eb', points: vis.map(v => ({ x: date(v.day), y: v.value })) }, { name: 'Top 10', color: '#a1a1aa', points: vis.map(v => ({ x: date(v.day), y: v.top10 })) }]} format={v => num(v)} />
      </Panel>
      <Panel bodyClass="">
        <DataTable rows={rows} columns={columns} loading={kws.loading} error={kws.error} onRetry={kws.reload} onRowClick={setOpen} searchKeys={['keyword', 'last_url']} initialSort={{ key: 'last_position', dir: 'asc' }}
          filters={[{ key: 'm', label: 'Bewegung', options: [{ value: 'up', label: 'verbessert' }, { value: 'down', label: 'verschlechtert' }], fn: (k, v) => v === 'up' ? k.change > 0 : k.change < 0 }]}
          empty={<EmptyState title="Keine getrackten Keywords">Lege unter „Keywords“ Begriffe an oder übernimm recherchierte Keywords ins Tracking.</EmptyState>} />
      </Panel>
      <SerpDrawer site={site} kw={open} onClose={() => setOpen(null)} />
      <p className="mt-2 text-xs muted">Hinweis: Der IH-Sichtbarkeitswert ist ein eigener, projektbezogener Index. Er ist <Badge>kein</Badge> Sistrix-Sichtbarkeitsindex und nicht zwischen Projekten mit unterschiedlichen Keyword-Sets vergleichbar.</p>
    </>
  );
}
