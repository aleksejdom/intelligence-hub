import { Link } from 'react-router-dom';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import CrawlControl from '../../components/CrawlControl.jsx';
import { Badge, EmptyState, LineChart, Meter, Notice, PageHeader, Panel, Stat, Tip } from '../../components/ui.jsx';
import { date, num, MODE, PROVIDER_LABEL, PRIORITY, path } from '../../lib/format.js';

export function ModeBadge({ mode }) {
  const m = MODE[mode] || { label: mode, tone: 'zinc' };
  return <Tip content={m.tip}><Badge tone={m.tone}>{m.label}</Badge></Tip>;
}

export default function GeoDashboard() {
  const { site } = useWorkspace();
  const sid = site?.id;
  const audits = useApi(sid ? `/api/sites/${sid}/geo/audits` : null);
  const vis = useApi(sid ? `/api/sites/${sid}/geo/visibility` : null);
  const tasks = useApi(sid ? `/api/tasks?siteId=${sid}&module=geo&status=open,in_progress` : null);
  if (!site) return <NoSite />;
  const a = audits.data?.[0];
  const cats = a?.breakdown?.categories || {};
  const real = (vis.data?.byProvider || []).filter(p => p.mode !== 'test');
  const answers = real.reduce((s, p) => s + p.answers, 0);
  const mentioned = real.reduce((s, p) => s + p.mentioned, 0);
  const cited = real.reduce((s, p) => s + p.cited, 0);
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, null, 'GEO Dashboard')} title="GEO Dashboard" description="Generative Engine Optimization: Eignung der Website als Quelle für KI-Antworten und beobachtete KI-Sichtbarkeit."
        actions={<CrawlControl siteId={sid} onDone={() => { audits.reload(); tasks.reload(); }} />} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="GEO-Score" value={a ? `${a.score}/100` : '–'} info={a?.breakdown?.disclaimer || 'Heuristischer Score – keine gemessene KI-Sichtbarkeit.'} sub={a ? `Audit vom ${date(a.created_at)}` : 'noch kein Audit'} />
        <Stat label="Offene GEO-Aufgaben" value={num(tasks.data?.length)} />
        <Stat label="Erfasste KI-Antworten" value={num(answers)} info="Ohne Testdaten. Enthält beobachtete, per API simulierte und manuell erfasste Antworten – siehe KI-Sichtbarkeit." />
        <Stat label="Marke erwähnt" value={answers ? `${Math.round((mentioned / answers) * 100)} %` : '–'} sub={answers ? `${mentioned} von ${answers}` : ''} />
        <Stat label="Website zitiert" value={answers ? `${Math.round((cited / answers) * 100)} %` : '–'} sub={answers ? `${cited} von ${answers}` : ''} />
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Panel title="GEO-Score nach Bereich" info="Gewichtete Kriterien; Details im GEO Audit.">
          {!a ? <EmptyState title="Noch kein GEO-Audit">Der GEO-Audit läuft automatisch nach jedem Crawl.</EmptyState> : (
            <div className="space-y-2.5">
              {Object.entries(cats).map(([k, v]) => (
                <div key={k}><div className="mb-1 flex justify-between text-xs"><span>{k}</span><span className="tabular-nums muted">{Math.round(v.points)} / {v.max}</span></div><Meter value={v.points} max={v.max} /></div>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="GEO-Score-Verlauf" className="lg:col-span-2">
          <LineChart series={[{ name: 'GEO-Score', color: '#0d9488', points: [...(audits.data || [])].reverse().map(x => ({ x: date(x.created_at), y: x.score })) }]} />
        </Panel>
        <Panel title="KI-Sichtbarkeit je Plattform" className="lg:col-span-2" actions={<Link to="/geo/visibility" className="text-xs muted hover:underline">Details</Link>} bodyClass="">
          {!(vis.data?.byProvider || []).length ? <EmptyState title="Noch keine KI-Antworten erfasst" action={<Link to="/geo/prompts" className="text-xs underline">Prompts anlegen</Link>}>Lege Prompts an und erfasse Antworten manuell oder – nach Freigabe eines GEO-Budgets – automatisch.</EmptyState> : (
            <table className="w-full text-[13px]"><thead><tr className="border-b border-zinc-100 text-left text-xs muted dark:border-zinc-800"><th className="px-3.5 py-2 font-medium">Plattform</th><th className="px-3 py-2 font-medium">Datenart</th><th className="px-3 py-2 text-right font-medium">Antworten</th><th className="px-3 py-2 text-right font-medium">Erwähnt</th><th className="px-3 py-2 text-right font-medium">Zitiert</th></tr></thead>
              <tbody>{vis.data.byProvider.map(p => <tr key={p.provider + p.mode} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800"><td className="px-3.5 py-1.5">{PROVIDER_LABEL[p.provider]}</td><td className="px-3 py-1.5"><ModeBadge mode={p.mode} /></td><td className="px-3 py-1.5 text-right tabular-nums">{p.answers}</td><td className="px-3 py-1.5 text-right tabular-nums">{p.mentioned}</td><td className="px-3 py-1.5 text-right tabular-nums">{p.cited}</td></tr>)}</tbody></table>
          )}
        </Panel>
        <Panel title="Wichtigste GEO-Aufgaben" actions={<Link to="/geo/audit" className="text-xs muted hover:underline">Alle</Link>} bodyClass="">
          {!tasks.data?.length ? <div className="px-3.5 py-4 text-[13px] muted">Keine offenen GEO-Aufgaben.</div> : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">{tasks.data.slice(0, 6).map(t => <li key={t.id} className="px-3.5 py-2"><div className="flex items-center gap-1.5 text-[13px]"><Badge tone={PRIORITY[t.priority].tone}>{PRIORITY[t.priority].label[0]}</Badge><span className="line-clamp-1">{t.problem}</span></div><div className="truncate font-mono text-[11px] muted">{t.url ? path(t.url) : 'Website-weit'}</div></li>)}</ul>
          )}
        </Panel>
      </div>
      <Notice tone="zinc" className="mt-3">Der GEO-Score bewertet, wie gut Inhalte technisch und inhaltlich als Quelle für KI-Systeme geeignet sind. Tatsächliche Sichtbarkeit wird ausschließlich unter „KI-Sichtbarkeit“ ausgewiesen – getrennt nach echten Beobachtungen und API-Antworten.</Notice>
    </>
  );
}
