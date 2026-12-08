import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Wand2, Play, ClipboardPaste, Trash2 } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import { Badge, Button, DataTable, Dialog, Drawer, EmptyState, ExternalUrl, Field, IconButton, Notice, PageHeader, Panel, Select, Textarea, Toggle, useToast, Tip, LoadingRows } from '../../components/ui.jsx';
import { api, del, patch, post } from '../../lib/api.js';
import { ago, dateTime, PROVIDER_LABEL } from '../../lib/format.js';
import { ModeBadge } from './Dashboard.jsx';

function ManualDialog({ prompt, onClose, onSaved }) {
  const [provider, setProvider] = useState('chatgpt');
  const [answer, setAnswer] = useState('');
  const [cites, setCites] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    setBusy(true);
    try {
      await post('/api/geo/observations', { prompt_id: prompt.id, provider, answer, citations: cites.split(/\s+/).filter(u => /^https?:\/\//.test(u)) });
      toast('Beobachtung gespeichert'); onSaved(); onClose();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!prompt} onClose={onClose} title="Echte Beobachtung manuell erfassen" wide footer={<><Button onClick={onClose}>Abbrechen</Button><Button variant="primary" busy={busy} disabled={!answer.trim()} onClick={save}>Speichern</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px]">Prompt: <strong>{prompt?.prompt}</strong></p>
        <Field label="Plattform"><Select value={provider} onChange={e => setProvider(e.target.value)}>{Object.entries(PROVIDER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Vollständige Antwort (Originaltext einfügen)"><Textarea rows={8} value={answer} onChange={e => setAnswer(e.target.value)} /></Field>
        <Field label="Zitierte Quellen" hint="Vollständige URLs, durch Leerzeichen oder Zeilen getrennt. URLs im Antworttext werden zusätzlich automatisch erkannt."><Textarea rows={3} value={cites} onChange={e => setCites(e.target.value)} /></Field>
        <p className="text-xs muted">Wird als „Manuell erfasst“ (echte Beobachtung) gekennzeichnet. Marken-, Wettbewerber-Erwähnungen und Zitate werden automatisch ausgewertet.</p>
      </div>
    </Dialog>
  );
}

function ObservationDrawer({ prompt, site, onClose }) {
  const obs = useApi(prompt ? `/api/sites/${site.id}/geo/observations` : null);
  const list = (obs.data || []).filter(o => o.prompt_id === prompt?.id);
  return (
    <Drawer open={!!prompt} onClose={onClose} title={prompt?.prompt || ''}>
      {obs.loading ? <LoadingRows /> : !list.length ? <EmptyState title="Noch keine Antworten">Erfasse eine Antwort manuell oder führe den Prompt über einen freigegebenen Provider aus.</EmptyState> : (
        <div className="space-y-4">
          {list.map(o => (
            <article key={o.id} className="card p-3">
              <header className="mb-2 flex flex-wrap items-center gap-2 text-xs"><strong className="text-[13px]">{PROVIDER_LABEL[o.provider]}</strong><ModeBadge mode={o.mode} />{o.brand_mentioned && <Badge tone="green">Marke erwähnt</Badge>}{o.site_cited && <Badge tone="green">Website zitiert</Badge>}<span className="ml-auto muted">{dateTime(o.created_at)}</span></header>
              <div className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-zinc-50 p-2.5 text-[13px] leading-relaxed dark:bg-zinc-950">{o.answer_raw || <em className="muted">(leer)</em>}</div>
              {o.citations?.length > 0 && <div className="mt-2"><div className="mb-1 text-xs font-medium muted">Zitierte Quellen ({o.citations.length})</div>
                <ol className="space-y-1 text-xs">{o.citations.map((c, i) => <li key={i}><span className="mr-1 muted">[{c.position}]</span><ExternalUrl url={c.url} className="text-xs" /> <span className="muted">({c.domain})</span>{c.segment && <div className="ml-5 mt-0.5 border-l-2 border-zinc-200 pl-2 text-[11px] muted dark:border-zinc-700">„{c.segment.slice(0, 240)}“</div>}</li>)}</ol></div>}
              {o.mentions?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{o.mentions.map((m, i) => <Tip key={i} content={m.context}><Badge tone={m.type === 'brand' ? 'green' : 'amber'}>{m.name}</Badge></Tip>)}</div>}
            </article>
          ))}
        </div>
      )}
    </Drawer>
  );
}

export default function Prompts() {
  const { site } = useWorkspace();
  const toast = useToast();
  const prompts = useApi(site ? `/api/sites/${site.id}/geo/prompts` : null);
  const providers = useApi('/api/geo/providers');
  const [add, setAdd] = useState(false);
  const [text, setText] = useState('');
  const [sugg, setSugg] = useState(null);
  const [pick, setPick] = useState(new Set());
  const [manual, setManual] = useState(null);
  const [view, setView] = useState(null);
  const [runDlg, setRunDlg] = useState(null);
  if (!site) return <NoSite />;
  const avail = (providers.data || []).filter(p => p.available);
  const loadSugg = async () => { try { setSugg(await api(`/api/sites/${site.id}/geo/prompt-suggestions`)); setPick(new Set()); } catch (e) { toast(e.message, 'error'); } };
  const savePrompts = async list => { try { const r = await post(`/api/sites/${site.id}/geo/prompts`, { prompts: list }); toast(`${r.added} Prompt(s) hinzugefügt`); prompts.reload(); } catch (e) { toast(e.message, 'error'); } };
  const columns = [
    { key: 'prompt', label: 'Prompt', className: 'min-w-[300px]', render: p => <div><div className="font-medium">{p.prompt}</div><div className="mt-0.5 flex gap-1">{p.topic && <Badge>{p.topic}</Badge>}{p.source === 'suggested' && <Badge tone="violet">Vorschlag</Badge>}</div></div> },
    { key: 'observations', label: 'Antworten', align: 'right' },
    { key: 'last', label: 'Letzte Antwort', sort: p => p.last?.created_at, render: p => p.last ? <span className="flex flex-wrap items-center gap-1 text-xs">{PROVIDER_LABEL[p.last.provider]} <ModeBadge mode={p.last.mode} />{p.last.brand_mentioned ? <Badge tone="green">erwähnt</Badge> : <Badge>nicht erwähnt</Badge>}<span className="muted">{ago(p.last.created_at)}</span></span> : <span className="text-xs muted">–</span> },
    { key: 'active', label: 'Aktiv', render: p => <span onClick={e => e.stopPropagation()}><Toggle checked={p.active} onChange={async v => { await patch(`/api/geo/prompts/${p.id}`, { active: v }); prompts.reload(); }} /></span> },
    { key: 'actions', label: '', sort: false, render: p => <span className="flex justify-end gap-1" onClick={e => e.stopPropagation()}>
      <Button size="sm" icon={ClipboardPaste} onClick={() => setManual(p)}>Erfassen</Button>
      <Tip content={avail.length ? 'Über freigegebenen Provider abfragen' : 'Kostenpflichtiges GEO-Monitoring ist nicht freigegeben'}><Button size="sm" icon={Play} disabled={!avail.length} onClick={() => setRunDlg({ prompt: p, provider: avail[0]?.id })}>Abfragen</Button></Tip>
      <IconButton icon={Trash2} label="Löschen" onClick={async () => { await del(`/api/geo/prompts/${p.id}`); prompts.reload(); }} />
    </span> }
  ];
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'GEO Intelligence', to: '/geo' }, 'Prompt Monitoring')} title="Prompt Monitoring"
        description="Eigene Prompts pro Kundenprojekt, regelbasierte Vorschläge und gespeicherte Original-Antworten der KI-Plattformen."
        actions={<><Button icon={Wand2} onClick={loadSugg}>Prompts vorschlagen</Button><Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Prompts</Button></>} />
      {!avail.length && providers.data && (
        <Notice tone="amber" className="mb-3">Automatische Abfragen sind deaktiviert: Kostenpflichtiges GEO-Monitoring muss zuerst unter <Link to="/settings" className="underline">Einstellungen</Link> mit separatem Budget freigegeben werden. Manuelle Erfassung echter Beobachtungen ist jederzeit möglich.</Notice>
      )}
      <Panel bodyClass="">
        <DataTable rows={prompts.data} columns={columns} loading={prompts.loading} error={prompts.error} onRetry={prompts.reload} onRowClick={setView} searchKeys={['prompt', 'topic']}
          empty={<EmptyState title="Noch keine Prompts" action={<Button icon={Wand2} onClick={loadSugg}>Vorschläge laden</Button>}>Prompts sind Fragen, die Nutzer KI-Assistenten stellen könnten – z. B. „Welcher Zahnarzt in Stuttgart ist empfehlenswert?“.</EmptyState>} />
      </Panel>
      <Panel title="Provider-Architektur" className="mt-3" bodyClass="">
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">{(providers.data || []).map(p => <li key={p.id} className="flex flex-wrap items-center gap-2 px-3.5 py-2 text-[13px]"><span className="w-44 font-medium">{p.label}</span><ModeBadge mode={p.mode} /><span className="flex-1 text-xs muted">{p.note}</span><Badge tone={p.available ? 'green' : 'zinc'}>{p.reason}</Badge></li>)}</ul>
      </Panel>
      <Dialog open={add} onClose={() => setAdd(false)} title="Prompts hinzufügen" footer={<><Button onClick={() => setAdd(false)}>Abbrechen</Button><Button variant="primary" disabled={!text.trim()} onClick={async () => { await savePrompts(text.split('\n').map(s => s.trim()).filter(s => s.length >= 3).map(prompt => ({ prompt }))); setText(''); setAdd(false); }}>Hinzufügen</Button></>}>
        <Field label="Ein Prompt pro Zeile"><Textarea rows={8} value={text} onChange={e => setText(e.target.value)} placeholder="Welcher Hautarzt in München hat kurzfristig Termine?" /></Field>
      </Dialog>
      <Dialog open={!!sugg} onClose={() => setSugg(null)} title="Prompt-Vorschläge" wide footer={<><Button onClick={() => setSugg(null)}>Schließen</Button><Button variant="primary" disabled={!pick.size} onClick={async () => { await savePrompts(sugg.filter(s => pick.has(s.prompt)).map(s => ({ prompt: s.prompt, topic: s.topic, source: 'suggested' }))); setSugg(null); }}>{pick.size} übernehmen</Button></>}>
        <p className="mb-2 text-xs muted">Regelbasiert aus Projekt-Keywords, Fragen in Überschriften der Website und Markennamen erzeugt (keine KI-Generierung).</p>
        {!sugg?.length ? <p className="text-[13px] muted">Keine neuen Vorschläge – zuerst Keywords anlegen oder die Website crawlen.</p> : (
          <ul className="max-h-96 divide-y divide-zinc-100 overflow-auto dark:divide-zinc-800">{sugg.map(s => <li key={s.prompt}><label className="flex cursor-pointer items-start gap-2 px-1 py-1.5 text-[13px]"><input type="checkbox" className="mt-1" checked={pick.has(s.prompt)} onChange={() => { const n = new Set(pick); n.has(s.prompt) ? n.delete(s.prompt) : n.add(s.prompt); setPick(n); }} /><span className="flex-1">{s.prompt}<span className="block text-[11px] muted">{s.reason}</span></span></label></li>)}</ul>
        )}
      </Dialog>
      <Dialog open={!!runDlg} onClose={() => setRunDlg(null)} title="Prompt kostenpflichtig abfragen" footer={<><Button onClick={() => setRunDlg(null)}>Abbrechen</Button><Button variant="primary" onClick={async () => { try { await post(`/api/geo/prompts/${runDlg.prompt.id}/run`, { provider: runDlg.provider }); toast('Abfrage gestartet – Antwort erscheint in Kürze'); setRunDlg(null); setTimeout(prompts.reload, 4000); } catch (e) { toast(e.message, 'error'); } }}>Abfragen</Button></>}>
        {runDlg && <div className="space-y-3 text-[13px]">
          <p>{runDlg.prompt.prompt}</p>
          <Field label="Provider"><Select value={runDlg.provider} onChange={e => setRunDlg({ ...runDlg, provider: e.target.value })}>{avail.map(p => <option key={p.id} value={p.id}>{p.label} – {p.mode === 'observed' ? 'echte Beobachtung' : p.mode === 'api_simulated' ? 'API-Antwort (simuliert)' : p.mode}</option>)}</Select></Field>
          <p className="text-xs muted">{avail.find(p => p.id === runDlg.provider)?.note} Kosten werden dem GEO-Budget belastet.</p>
        </div>}
      </Dialog>
      <ManualDialog prompt={manual} onClose={() => setManual(null)} onSaved={prompts.reload} />
      <ObservationDrawer prompt={view} site={site} onClose={() => setView(null)} />
    </>
  );
}
