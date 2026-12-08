import { useMemo, useState } from 'react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import { Badge, DataTable, EmptyState, LineChart, Notice, PageHeader, Panel, Toggle, Tip } from '../../components/ui.jsx';
import { date, dateTime, PROVIDER_LABEL, MODE } from '../../lib/format.js';
import { ModeBadge } from './Dashboard.jsx';

const COLORS = { chatgpt: '#10a37f', google_ai_overview: '#4285f4', gemini: '#8b5cf6', perplexity: '#0ea5e9', copilot: '#f59e0b' };

export default function GeoVisibility() {
  const { site } = useWorkspace();
  const [showTest, setShowTest] = useState(false);
  const [metric, setMetric] = useState('mentioned');
  const vis = useApi(site ? `/api/sites/${site.id}/geo/visibility` : null);
  const obs = useApi(site ? `/api/sites/${site.id}/geo/observations` : null);
  const series = useMemo(() => {
    const tl = (vis.data?.timeline || []).filter(t => showTest || t.mode !== 'test');
    const weeks = [...new Set(tl.map(t => t.week))].sort();
    const providers = [...new Set(tl.map(t => t.provider))];
    return providers.map(p => ({ name: PROVIDER_LABEL[p], color: COLORS[p], points: weeks.map(w => { const rows = tl.filter(t => t.week === w && t.provider === p); const a = rows.reduce((s, r) => s + r.answers, 0); return { x: date(w), y: a ? Math.round((rows.reduce((s, r) => s + r[metric], 0) / a) * 100) : null }; }) }));
  }, [vis.data, showTest, metric]);
  if (!site) return <NoSite />;
  const rows = (obs.data || []).filter(o => showTest || o.mode !== 'test');
  const columns = [
    { key: 'created_at', label: 'Datum', render: o => <span className="text-xs">{dateTime(o.created_at)}</span> },
    { key: 'provider', label: 'Plattform', render: o => PROVIDER_LABEL[o.provider] },
    { key: 'mode', label: 'Datenart', render: o => <ModeBadge mode={o.mode} /> },
    { key: 'prompt', label: 'Prompt', className: 'min-w-[260px]', render: o => <span className="line-clamp-2">{o.prompt || '–'}</span> },
    { key: 'brand_mentioned', label: 'Erwähnt', sort: o => (o.brand_mentioned ? 1 : 0), render: o => o.brand_mentioned ? <Badge tone="green">ja</Badge> : <Badge>nein</Badge> },
    { key: 'site_cited', label: 'Zitiert', sort: o => (o.site_cited ? 1 : 0), render: o => o.site_cited ? <Badge tone="green">ja</Badge> : <Badge>nein</Badge> },
    { key: 'citations', label: 'Quellen', align: 'right', sort: o => o.citations?.length || 0, render: o => o.citations?.length || 0 }
  ];
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'GEO Intelligence', to: '/geo' }, 'KI-Sichtbarkeit')} title="KI-Sichtbarkeit"
        description="Historische Entwicklung von Erwähnungen und Zitaten je Plattform. Echte Beobachtungen, API-Antworten und Testdaten sind getrennt gekennzeichnet."
        actions={<Toggle checked={showTest} onChange={setShowTest} label="Testdaten anzeigen" />} />
      <Notice tone="zinc" className="mb-3">
        <strong>Datenarten:</strong> {Object.entries(MODE).map(([k, m]) => <Tip key={k} content={m.tip}><Badge tone={m.tone} className="mx-0.5">{m.label}</Badge></Tip>)} – „API-Antwort“ ist eine simulierte Modellantwort und keine gemessene Sichtbarkeit in der jeweiligen Plattform-Oberfläche.
      </Notice>
      <Panel title="Entwicklung je Plattform (Anteil der Antworten in %)" className="mb-3"
        actions={<div className="flex gap-1">{[['mentioned', 'Marke erwähnt'], ['cited', 'Website zitiert']].map(([k, l]) => <button key={k} onClick={() => setMetric(k)} className={`rounded px-2 py-0.5 text-xs ${metric === k ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'muted hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}>{l}</button>)}</div>}>
        {series.length ? <LineChart series={series} format={v => `${v} %`} /> : <EmptyState title="Noch keine Daten">Erfasse Antworten im Prompt Monitoring.</EmptyState>}
      </Panel>
      <Panel title="Alle Antworten" bodyClass="">
        <DataTable rows={rows} columns={columns} loading={obs.loading} error={obs.error} onRetry={obs.reload} searchKeys={['prompt', 'answer_raw']}
          filters={[{ key: 'p', label: 'Plattform', options: Object.entries(PROVIDER_LABEL).map(([v, l]) => ({ value: v, label: l })), fn: (o, v) => o.provider === v }, { key: 'm', label: 'Datenart', options: Object.entries(MODE).map(([v, m]) => ({ value: v, label: m.label })), fn: (o, v) => o.mode === v }]}
          empty={<EmptyState title="Keine Antworten erfasst">Unter „Prompt Monitoring“ Antworten manuell erfassen oder abfragen.</EmptyState>} />
      </Panel>
    </>
  );
}
