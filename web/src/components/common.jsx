import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Globe, ExternalLink, PencilLine, Wallet } from 'lucide-react';
import { useWorkspace } from './Workspace.jsx';
import { Badge, Button, DataTable, Dialog, Drawer, EmptyState, ErrorBox, ExternalUrl, Field, Notice, Select, Textarea, Tip, useToast, cx } from './ui.jsx';
import { PRIORITY, STATUS, path as urlPath, usd, dateTime } from '../lib/format.js';
import { api, patch } from '../lib/api.js';

export function useSite() {
  const ws = useWorkspace();
  return ws;
}

export function NoSite() {
  const { sites } = useWorkspace();
  return (
    <div className="card">
      <EmptyState icon={Globe} title={sites?.length ? 'Keine Website ausgewählt' : 'Noch keine Website angelegt'}
        action={<Link to="/clients"><Button variant="primary">{sites?.length ? 'Website wählen' : 'Kunden & Website anlegen'}</Button></Link>}>
        {sites?.length ? 'Wähle oben eine Website aus, um die Analyse zu sehen.' : 'Lege zuerst einen Kunden und dessen Website an. Die Analyse funktioniert ohne WordPress-Plugin für jede öffentlich erreichbare Website.'}
      </EmptyState>
    </div>
  );
}

export const siteCrumbs = (site, section, page) => [
  { label: site?.client_name || 'Workspace', to: '/clients' },
  { label: site?.name || '–' },
  ...(section ? [{ label: section.label, to: section.to }] : []),
  ...(page ? [{ label: page }] : [])
];

// ---------------- Aufgaben ----------------
const prioOpts = Object.entries(PRIORITY).map(([value, v]) => ({ value, label: v.label }));
const statusOpts = Object.entries(STATUS).map(([value, v]) => ({ value, label: v.label }));

export function TaskStatusSelect({ task, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Select value={task.status} disabled={busy} aria-label="Bearbeitungsstatus" className="h-7 w-28 text-xs" onClick={e => e.stopPropagation()}
      onChange={async e => {
        setBusy(true);
        try { onChange(await patch(`/api/tasks/${task.id}`, { status: e.target.value })); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
      }}>
      {statusOpts.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </Select>
  );
}

export function TaskTable({ tasks, loading, error, onRetry, onChange, showSite, showModule, emptyText }) {
  const [open, setOpen] = useState(null);
  const update = t => { onChange(t); if (open?.id === t.id) setOpen({ ...open, ...t }); };
  const columns = [
    { key: 'priority', label: 'Priorität', sort: t => t.impact_score, render: t => <Badge tone={PRIORITY[t.priority].tone}>{PRIORITY[t.priority].label}</Badge>, info: 'Priorität aus Schweregrad, Seitenbedeutung (Klicktiefe, Sitemap) und – bei Keyword-Aufgaben – geschätztem Suchvolumen.' },
    ...(showModule ? [{ key: 'module', label: 'Modul', render: t => <Badge tone={t.module === 'seo' ? 'blue' : 'teal'}>{t.module.toUpperCase()}</Badge> }] : []),
    ...(showSite ? [{ key: 'site_name', label: 'Website' }] : []),
    { key: 'url', label: 'URL', className: 'max-w-[220px]', render: t => t.url ? <span className="block truncate font-mono text-xs" title={t.url}>{urlPath(t.url)}</span> : <span className="text-xs muted">Website-weit</span> },
    { key: 'problem', label: 'Problem', className: 'min-w-[220px]', render: t => <div><div className="font-medium">{t.problem}</div><div className="mt-0.5 line-clamp-1 text-xs muted">{t.element}</div></div> },
    { key: 'keyword', label: 'Keyword', render: t => t.keyword ? <Badge>{t.keyword}</Badge> : <span className="muted">–</span> },
    { key: 'recommendation', label: 'Empfehlung', className: 'min-w-[260px] max-w-[380px]', sort: false, render: t => <span className="line-clamp-2 text-xs">{t.recommendation}</span> },
    { key: 'status', label: 'Status', sort: t => ['in_progress', 'open', 'done', 'ignored'].indexOf(t.status), render: t => <TaskStatusSelect task={t} onChange={update} /> }
  ];
  return (
    <>
      <DataTable rows={tasks} columns={columns} loading={loading} error={error} onRetry={onRetry} onRowClick={setOpen}
        searchKeys={['url', 'problem', 'keyword', 'element', 'recommendation', 'site_name']}
        filters={[
          { key: 'p', label: 'Priorität', options: prioOpts, fn: (t, v) => t.priority === v },
          { key: 's', label: 'Status', options: statusOpts, fn: (t, v) => t.status === v },
          ...(showModule ? [{ key: 'm', label: 'Modul', options: [{ value: 'seo', label: 'SEO' }, { value: 'geo', label: 'GEO' }], fn: (t, v) => t.module === v }] : []),
          { key: 'c', label: 'Typ', options: [...new Set((tasks || []).map(t => t.problem.replace(/„.*“/, '…')))].slice(0, 60).map(p => ({ value: p, label: p.slice(0, 50) })), fn: (t, v) => t.problem.replace(/„.*“/, '…') === v }
        ]}
        empty={<EmptyState title={emptyText?.title || 'Keine Aufgaben'}>{emptyText?.body || 'Für die aktuelle Auswahl gibt es keine offenen Optimierungsaufgaben.'}</EmptyState>} />
      <TaskDrawer task={open} onClose={() => setOpen(null)} onChange={update} />
    </>
  );
}

function Row({ label, children, mono }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 border-b border-zinc-100 py-2 text-[13px] last:border-0 dark:border-zinc-800">
      <div className="text-xs muted">{label}</div>
      <div className={cx('min-w-0 whitespace-pre-wrap break-words', mono && 'font-mono text-xs')}>{children || <span className="muted">–</span>}</div>
    </div>
  );
}

export function TaskDrawer({ task, onClose, onChange }) {
  const [note, setNote] = useState('');
  const toast = useToast();
  if (!task) return null;
  return (
    <Drawer open={!!task} onClose={onClose} title={task.problem}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone={task.module === 'seo' ? 'blue' : 'teal'}>{task.module.toUpperCase()}</Badge>
        <Badge tone={PRIORITY[task.priority].tone}>Priorität: {PRIORITY[task.priority].label}</Badge>
        {task.auto_resolved && <Tip content="Bei der letzten Prüfung nicht mehr festgestellt."><Badge tone="green">automatisch erledigt</Badge></Tip>}
        <div className="ml-auto"><TaskStatusSelect task={task} onChange={onChange} /></div>
      </div>
      <Row label="Betroffene URL">{task.url ? <ExternalUrl url={task.url} /> : 'Website-weit'}</Row>
      <Row label="Element / Abschnitt" mono>{task.element}</Row>
      <Row label="Aktueller Zustand" mono>{task.current_state}</Row>
      <Row label="Festgestelltes Problem">{task.problem}</Row>
      <Row label="Relevantes Keyword">{task.keyword}</Row>
      <Row label="Handlungsempfehlung"><span className="font-medium">{task.recommendation}</span></Row>
      <Row label="Begründung">{task.reasoning}</Row>
      <Row label="Priorität">{PRIORITY[task.priority].label}</Row>
      <Row label="Bearbeitungsstatus">{STATUS[task.status].label}</Row>
      <Row label="Erstellt / geprüft">{dateTime(task.created_at)} · zuletzt festgestellt {dateTime(task.last_seen_at)}</Row>
      {(task.wp_edit_url || task.wp_builder_edit_url) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {task.wp_edit_url && <a href={task.wp_edit_url} target="_blank" rel="noreferrer"><Button size="sm" icon={PencilLine}>Im WordPress-Editor öffnen</Button></a>}
          {task.wp_builder_edit_url && <a href={task.wp_builder_edit_url} target="_blank" rel="noreferrer"><Button size="sm" icon={ExternalLink}>Im Pagebuilder öffnen</Button></a>}
        </div>
      )}
      <div className="mt-4">
        <Field label="Notiz">
          <Textarea defaultValue={task.note || ''} onChange={e => setNote(e.target.value)} placeholder="z. B. mit Claude überarbeitet am …" />
        </Field>
        <Button size="sm" className="mt-2" onClick={async () => { try { onChange(await patch(`/api/tasks/${task.id}`, { note })); toast('Notiz gespeichert'); } catch (e) { toast(e.message, 'error'); } }}>Notiz speichern</Button>
      </div>
    </Drawer>
  );
}

// ---------------- Kostenpflichtige Aktion mit Vorab-Schätzung ----------------
export function PaidAction({ siteId, action, label, icon, onRun, limit, variant = 'secondary', size }) {
  const [est, setEst] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const open = async () => {
    setError(null);
    try { setEst(await api(`/api/sites/${siteId}/estimate?action=${action}${limit ? '&limit=' + limit : ''}`)); } catch (e) { toast(e.message, 'error'); }
  };
  const run = async () => {
    setBusy(true); setError(null);
    try { await onRun(); setEst(null); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <>
      <Button icon={icon} onClick={open} variant={variant} size={size}>{label}</Button>
      <Dialog open={!!est} onClose={() => setEst(null)} title={label}
        footer={<><Button onClick={() => setEst(null)}>Abbrechen</Button><Button variant="primary" busy={busy} disabled={!est?.allowed || est?.mode === 'unconfigured'} onClick={run}>Kostenpflichtig ausführen</Button></>}>
        {est && (
          <div className="space-y-3 text-[13px]">
            {est.mode === 'test' && <Notice tone="red">Testmodus aktiv: Es werden klar gekennzeichnete Testdaten erzeugt, keine echten Abfragen und keine Kosten.</Notice>}
            {est.mode === 'unconfigured' && <Notice tone="amber">DataForSEO ist nicht konfiguriert. Zugangsdaten unter <Link className="underline" to="/settings">Einstellungen</Link> hinterlegen.</Notice>}
            {est.mode === 'sandbox' && <Notice tone="amber">Sandbox-Modus: DataForSEO liefert Beispieldaten ohne Kosten.</Notice>}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-zinc-200 p-2.5 dark:border-zinc-800"><div className="text-xs muted">Geschätzte Kosten</div><div className="text-base font-semibold tabular-nums">{usd(est.estimate)}</div><div className="text-[11px] muted">{est.units} Einheiten</div></div>
              <div className="rounded-md border border-zinc-200 p-2.5 dark:border-zinc-800"><div className="text-xs muted">Verbleibendes Budget</div><div className="text-base font-semibold tabular-nums">{usd(est.budget.remaining, 2)}</div><div className="text-[11px] muted">von {usd(est.budget.budget, 2)} ({est.budget.pct} % genutzt)</div></div>
            </div>
            {est.monthlyProjection != null && <p className="text-xs muted">Bei wöchentlichem Tracking ca. {usd(est.monthlyProjection)} pro Monat für diese Website.</p>}
            {!est.allowed && est.mode !== 'unconfigured' && <Notice tone="red" icon={Wallet}>Das Monatsbudget reicht für diese Abfrage nicht aus. Neue kostenpflichtige Abfragen sind gesperrt.</Notice>}
            <p className="text-xs muted">Die tatsächlichen Kosten meldet DataForSEO je Anfrage; sie werden im Bereich „API & Kosten“ erfasst. Bereits gecachte Daten verursachen keine Kosten.</p>
            <ErrorBox error={error} />
          </div>
        )}
      </Dialog>
    </>
  );
}
