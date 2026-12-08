import { useState } from 'react';
import { Plus, Telescope, Trash2 } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, PaidAction, siteCrumbs } from '../../components/common.jsx';
import { Badge, Button, DataTable, EmptyState, IconButton, Input, PageHeader, Panel, Position, TestBadge, useToast, Tip } from '../../components/ui.jsx';
import { del, post } from '../../lib/api.js';
import { num } from '../../lib/format.js';

export default function Competitors() {
  const { site } = useWorkspace();
  const [domain, setDomain] = useState('');
  const toast = useToast();
  const comps = useApi(site ? `/api/sites/${site.id}/competitors` : null);
  const matrix = useApi(site ? `/api/sites/${site.id}/competitors/matrix` : null);
  if (!site) return <NoSite />;
  const add = async e => {
    e.preventDefault();
    try { await post(`/api/sites/${site.id}/competitors`, { domain }); setDomain(''); comps.reload(); matrix.reload(); } catch (err) { toast(err.message, 'error'); }
  };
  const cols = (matrix.data?.competitors || []);
  const mcolumns = [
    { key: 'keyword', label: 'Keyword', render: r => <span className="inline-flex items-center gap-1.5 font-medium">{r.keyword}{r.is_test && <TestBadge label="T" />}</span> },
    { key: 'search_volume', label: 'Volumen', align: 'right', render: r => num(r.search_volume) },
    { key: 'own', label: 'Eigene', align: 'right', sort: r => r.own ?? 999, render: r => <Position value={r.own} /> },
    ...cols.map(d => ({ key: d, label: d.length > 18 ? d.slice(0, 16) + '…' : d, align: 'right', sort: r => r.competitors[d] ?? 999, render: r => {
      const p = r.competitors[d];
      const better = p && (!r.own || p < r.own);
      return <span className={better ? 'font-medium text-red-600 dark:text-red-400' : ''}><Position value={p} /></span>;
    } }))
  ];
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'SEO Intelligence', to: '/seo' }, 'Wettbewerber')} title="Wettbewerber"
        description="Wettbewerber auf Keyword-Ebene: Positionen stammen aus den gespeicherten Suchergebnissen deiner Ranking-Messungen (ohne Zusatzkosten)."
        actions={<PaidAction siteId={site.id} action="competitors" icon={Telescope} label="Wettbewerber ermitteln" onRun={async () => { const r = await post(`/api/sites/${site.id}/competitors/discover`); toast(`${r.found} Wettbewerber gefunden`); comps.reload(); matrix.reload(); }} />} />
      <div className="grid gap-3 lg:grid-cols-3">
        <Panel title="Wettbewerber" bodyClass="">
          <form onSubmit={add} className="flex gap-2 border-b border-zinc-100 p-2.5 dark:border-zinc-800"><Input value={domain} onChange={e => setDomain(e.target.value)} placeholder="wettbewerber.de" aria-label="Domain hinzufügen" /><Button icon={Plus} type="submit" disabled={!domain}>Hinzufügen</Button></form>
          {!comps.data?.length ? <EmptyState title="Keine Wettbewerber">Füge Domains manuell hinzu oder ermittle sie automatisch (DataForSEO Labs).</EmptyState> : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {comps.data.map(c => (
                <li key={c.id} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                  <div className="min-w-0 flex-1"><div className="truncate font-medium">{c.domain}</div>
                    {c.metrics && <div className="text-xs muted">{num(c.metrics.intersections)} gemeinsame Keywords · Ø Pos. {c.metrics.avg_position ?? '–'}</div>}</div>
                  {c.source !== 'manual' && <Badge tone={c.source === 'test' ? 'red' : 'blue'}>{c.source === 'test' ? 'Test' : 'auto'}</Badge>}
                  <IconButton icon={Trash2} label="Entfernen" onClick={async () => { await del(`/api/competitors/${c.id}`); comps.reload(); matrix.reload(); }} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Positionsvergleich je Keyword" className="lg:col-span-2" info="Rot = Wettbewerber rankt besser als du. Basis: letzte gespeicherte SERP je getracktem Keyword (Top-Tiefe laut Projekt)." bodyClass="">
          <DataTable rows={matrix.data?.rows} columns={mcolumns} loading={matrix.loading} error={matrix.error} onRetry={matrix.reload} searchKeys={['keyword']}
            empty={<EmptyState title="Noch keine Vergleichsdaten">Daten erscheinen nach der ersten Ranking-Messung mit hinterlegten Wettbewerbern.</EmptyState>} />
        </Panel>
      </div>
      <p className="mt-2 text-xs muted"><Tip content="Gemeinsame Keywords und Ø-Position stammen aus DataForSEO Labs (Datenbankschätzung).">Kennzahlen der automatisch ermittelten Wettbewerber sind Schätzwerte.</Tip></p>
    </>
  );
}
