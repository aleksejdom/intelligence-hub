import { useState } from 'react';
import { RefreshCw, CheckCircle2, XCircle } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, TaskTable, siteCrumbs } from '../../components/common.jsx';
import CrawlControl from '../../components/CrawlControl.jsx';
import { Badge, Button, DataTable, EmptyState, Meter, Notice, PageHeader, Panel, ScoreBadge, Tabs, useToast, Tip } from '../../components/ui.jsx';
import { post } from '../../lib/api.js';
import { date, path } from '../../lib/format.js';

export default function GeoAudit() {
  const { site } = useWorkspace();
  const [tab, setTab] = useState('criteria');
  const toast = useToast();
  const audits = useApi(site ? `/api/sites/${site.id}/geo/audits` : null);
  const tasks = useApi(site ? `/api/tasks?siteId=${site.id}&module=geo&status=open,in_progress` : null);
  if (!site) return <NoSite />;
  const a = audits.data?.[0];
  const b = a?.breakdown;
  const rerun = async () => { try { await post(`/api/sites/${site.id}/geo/audit`); toast('GEO-Audit gestartet'); setTimeout(() => { audits.reload(); tasks.reload(); }, 2500); } catch (e) { toast(e.message, 'error'); } };
  const cats = b ? [...new Set(b.criteria.map(c => c.category))] : [];
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'GEO Intelligence', to: '/geo' }, 'GEO Audit')} title="GEO Audit"
        description="Nachvollziehbarer heuristischer GEO-Score (0–100) aus technischer Zugänglichkeit, strukturierten Daten, Zitierfähigkeit, Informationsqualität, Entitäten und Vertrauenssignalen."
        actions={<><Button icon={RefreshCw} onClick={rerun} disabled={!a}>Score neu berechnen</Button><CrawlControl siteId={site.id} onDone={() => { audits.reload(); tasks.reload(); }} /></>} />
      {b?.disclaimer && <Notice tone="zinc" className="mb-3">{b.disclaimer}</Notice>}
      {!a && !audits.loading ? <div className="card"><EmptyState title="Noch kein GEO-Audit">Starte einen Crawl – der GEO-Audit wird im Anschluss automatisch berechnet.</EmptyState></div> : a && (
        <>
          <div className="mb-4 grid gap-3 md:grid-cols-[200px_1fr]">
            <div className="card flex flex-col items-center justify-center p-4">
              <div className="text-4xl font-semibold tabular-nums tracking-tight">{a.score}</div>
              <div className="text-xs muted">von 100 · {a.pages} Seiten · {date(a.created_at)}</div>
            </div>
            <div className="card grid gap-x-6 gap-y-2.5 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(b.categories).map(([k, v]) => <div key={k}><div className="mb-1 flex justify-between text-xs"><span>{k}</span><span className="tabular-nums muted">{Math.round(v.points)}/{v.max}</span></div><Meter value={v.points} max={v.max} /></div>)}
            </div>
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'criteria', label: 'Kriterien', count: b.criteria.length }, { id: 'tasks', label: 'GEO-Aufgaben', count: tasks.data?.length }, { id: 'pages', label: 'Seiten-Scores', count: b.pageScores?.length }, { id: 'bots', label: 'KI-Crawler' }]} />
          {tab === 'criteria' && cats.map(cat => (
            <Panel key={cat} title={cat} className="mb-3" bodyClass="">
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {b.criteria.filter(c => c.category === cat).map(c => (
                  <li key={c.name} className="grid grid-cols-[20px_1fr_80px] items-start gap-2 px-3.5 py-2 text-[13px] md:grid-cols-[20px_240px_1fr_80px]">
                    {c.pass ? <CheckCircle2 className="mt-0.5 size-4 text-emerald-500" /> : <XCircle className="mt-0.5 size-4 text-amber-500" />}
                    <div className="font-medium">{c.name}</div>
                    <div className="col-span-3 text-xs muted md:col-span-1 md:text-[13px]">{c.detail}{!c.pass && <div className="mt-0.5 text-xs text-zinc-700 dark:text-zinc-300">→ {c.tip}</div>}</div>
                    <div className="text-right tabular-nums">{c.points.toLocaleString("de-DE")}/{c.max}</div>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
          {tab === 'tasks' && <Panel bodyClass=""><TaskTable tasks={tasks.data} loading={tasks.loading} error={tasks.error} onRetry={tasks.reload} onChange={t => tasks.setData(d => d.map(x => x.id === t.id ? { ...x, ...t } : x))} /></Panel>}
          {tab === 'pages' && <Panel bodyClass="" info="Vereinfachter Score je Seite (Absatzstruktur, Schema, Tiefe, Überschriften, Fragen, Listen, Autor, Datum, Quellen).">
            <DataTable rows={b.pageScores} rowKey={r => r.url} searchKeys={['url']} initialSort={{ key: 'score', dir: 'asc' }}
              columns={[{ key: 'url', label: 'URL', render: r => <span className="font-mono text-xs">{path(r.url)}</span> }, { key: 'score', label: 'Score', align: 'right', render: r => <ScoreBadge score={r.score} /> }]} />
          </Panel>}
          {tab === 'bots' && <Panel title="Zugriff von KI-Crawlern laut robots.txt" bodyClass="">
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">{Object.entries(b.aiAccess || {}).map(([bot, ok]) => <li key={bot} className="flex items-center justify-between px-3.5 py-2 text-[13px]"><span className="font-mono text-xs">{bot}</span>{ok ? <Badge tone="green">erlaubt</Badge> : <Tip content="Per robots.txt für die Startseite gesperrt."><Badge tone="red">gesperrt</Badge></Tip>}</li>)}</ul>
          </Panel>}
        </>
      )}
    </>
  );
}
