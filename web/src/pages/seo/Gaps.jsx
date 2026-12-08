import { useState } from 'react';
import { GitCompareArrows, Plus } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import { Badge, Button, DataTable, Dialog, EmptyState, EstimateBadge, ErrorBox, ExternalUrl, Field, Notice, PageHeader, Panel, Position, Select, TestBadge, useToast } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { num, usd } from '../../lib/format.js';

export default function Gaps() {
  const { site } = useWorkspace();
  const comps = useApi(site ? `/api/sites/${site.id}/competitors` : null);
  const [domain, setDomain] = useState('');
  const [res, setRes] = useState(null);
  const [est, setEst] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sel, setSel] = useState(new Set());
  const toast = useToast();
  if (!site) return <NoSite />;
  const prepare = async () => { setError(null); try { setEst(await api(`/api/sites/${site.id}/estimate?action=gap&limit=100`)); } catch (e) { setError(e); } };
  const run = async () => {
    setBusy(true); setError(null);
    try { setRes(await post(`/api/sites/${site.id}/gap`, { domain, limit: 100 })); setEst(null); setSel(new Set()); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const addSelected = async () => {
    try { const r = await post(`/api/sites/${site.id}/keywords`, { keywords: [...sel], tracked: true, tags: ['gap'] }); toast(`${r.added} Keyword(s) übernommen und getrackt`); setSel(new Set()); } catch (e) { toast(e.message, 'error'); }
  };
  const columns = [
    { key: 'keyword', label: 'Keyword', render: r => <span className="inline-flex items-center gap-1.5 font-medium">{r.keyword}{r.in_project && <Badge tone="green">im Projekt</Badge>}</span> },
    { key: 'search_volume', label: 'Suchvolumen', align: 'right', info: 'Schätzwert', render: r => num(r.search_volume) },
    { key: 'competitor_position', label: 'Pos. Wettbewerber', align: 'right', render: r => <Position value={r.competitor_position} /> },
    { key: 'own_position', label: 'Eigene Pos.', align: 'right', render: r => <Position value={r.own_position} /> },
    { key: 'competitor_url', label: 'URL Wettbewerber', className: 'max-w-[320px]', render: r => <ExternalUrl url={r.competitor_url} className="text-xs" /> }
  ];
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'SEO Intelligence', to: '/seo' }, 'Keyword-Gaps')} title="Keyword-Gaps" badge={<EstimateBadge />}
        description="Keywords, für die ein Wettbewerber rankt, deine Website aber nicht (DataForSEO Labs Domain Intersection). Ergebnisse werden 7 Tage gecacht." />
      <div className="card mb-3 flex flex-wrap items-end gap-2 p-3">
        <Field label="Wettbewerber" className="min-w-64">
          <Select value={domain} onChange={e => setDomain(e.target.value)}>
            <option value="">Wettbewerber wählen…</option>
            {(comps.data || []).map(c => <option key={c.id} value={c.domain}>{c.domain}</option>)}
          </Select>
        </Field>
        <Button variant="primary" icon={GitCompareArrows} disabled={!domain} onClick={prepare}>Gap-Analyse starten</Button>
        {!comps.data?.length && <span className="text-xs muted">Zuerst unter „Wettbewerber“ Domains hinzufügen.</span>}
      </div>
      <ErrorBox error={error} className="mb-3" />
      {res?.test && <Notice tone="red" className="mb-3">Testdaten – keine echten Wettbewerbsdaten.</Notice>}
      <Panel title={res ? <span className="flex items-center gap-2">Gaps gegenüber {res.competitor}{res.cached && <Badge>aus Cache</Badge>}{res.test && <TestBadge />}</span> : 'Ergebnis'} bodyClass="">
        {!res ? <EmptyState icon={GitCompareArrows} title="Noch keine Analyse">Wähle einen Wettbewerber und starte die Analyse. Vorab siehst du die geschätzten Kosten.</EmptyState> : (
          <DataTable rows={res.rows} columns={columns} rowKey={r => r.keyword} selectable selected={sel} onSelect={setSel} searchKeys={['keyword']} initialSort={{ key: 'search_volume', dir: 'desc' }}
            toolbar={sel.size > 0 && <Button size="sm" icon={Plus} onClick={addSelected}>{sel.size} ins Tracking übernehmen</Button>} />
        )}
      </Panel>
      <Dialog open={!!est} onClose={() => setEst(null)} title="Kosten der Gap-Analyse"
        footer={<><Button onClick={() => setEst(null)}>Abbrechen</Button><Button variant="primary" busy={busy} disabled={!est?.allowed || est?.mode === 'unconfigured'} onClick={run}>Ausführen</Button></>}>
        {est && <div className="space-y-2 text-[13px]">
          {est.mode === 'test' && <Notice tone="red">Testmodus: Es werden Testdaten erzeugt.</Notice>}
          {est.mode === 'unconfigured' && <Notice tone="amber">DataForSEO ist nicht konfiguriert.</Notice>}
          <p>Geschätzte Kosten: <strong>{usd(est.estimate)}</strong> (bis zu 100 Keywords). Verbleibendes Budget: {usd(est.budget.remaining, 2)}.</p>
          <p className="text-xs muted">Liegt ein Ergebnis der letzten 7 Tage im Cache, entstehen keine Kosten.</p>
        </div>}
      </Dialog>
    </>
  );
}
