import { useEffect, useState } from 'react';
import { Save, PlugZap, Trash2, LogOut } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { Badge, Button, DataTable, ErrorBox, Field, Input, Notice, PageHeader, Panel, Select, Tabs, Toggle, useToast, LoadingRows } from '../../components/ui.jsx';
import { del, post, put, patch } from '../../lib/api.js';
import { dateTime, usd } from '../../lib/format.js';

function General({ s, onSaved }) {
  const [f, setF] = useState(s);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const toast = useToast();
  useEffect(() => setF(s), [s]);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await patch('/api/settings', { seo_budget_usd: Number(f.seo_budget_usd), geo_budget_usd: Number(f.geo_budget_usd), geo_paid_enabled: !!f.geo_paid_enabled, dfs_mode: f.dfs_mode, rank_default_depth: Number(f.rank_default_depth), rank_weekday: Number(f.rank_weekday), rank_hour_utc: Number(f.rank_hour_utc), default_device: f.default_device, cache_days_volume: Number(f.cache_days_volume), cache_days_labs: Number(f.cache_days_labs) });
      toast('Einstellungen gespeichert'); onSaved();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Budget & Kostenkontrolle">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Monatliches SEO-Budget (USD)" hint="Internes Limit für DataForSEO-Abfragen des SEO-Moduls"><Input type="number" step="0.5" min="0" value={f.seo_budget_usd} onChange={e => set('seo_budget_usd', e.target.value)} /></Field>
          <Field label="Separates GEO-Budget (USD)" hint="Nur für kostenpflichtiges KI-Monitoring"><Input type="number" step="0.5" min="0" value={f.geo_budget_usd} onChange={e => set('geo_budget_usd', e.target.value)} /></Field>
        </div>
        <div className="mt-3 rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
          <Toggle checked={!!f.geo_paid_enabled} onChange={v => set('geo_paid_enabled', v)} label="Kostenpflichtiges GEO-Monitoring freigeben" />
          <p className="mt-1.5 text-xs muted">Erlaubt automatische Abfragen über ChatGPT-, Gemini- und Perplexity-APIs sowie Google AI Overviews. Erfordert ein GEO-Budget &gt; 0. Ohne Freigabe sind nur manuelle Erfassungen möglich.</p>
        </div>
      </Panel>
      <Panel title="DataForSEO-Modus & Rankings">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Datenquelle" hint="Test erzeugt klar gekennzeichnete Testdaten ohne Kosten">
            <Select value={f.dfs_mode} onChange={e => set('dfs_mode', e.target.value)}><option value="live">Live (echte Daten)</option><option value="sandbox">Sandbox (DataForSEO-Beispieldaten)</option><option value="test">Testmodus (lokale Testdaten)</option></Select>
          </Field>
          <Field label="Standard-Ergebnistiefe"><Select value={f.rank_default_depth} onChange={e => set('rank_default_depth', e.target.value)}>{[10, 20, 30, 50, 100].map(d => <option key={d} value={d}>Top {d}</option>)}</Select></Field>
          <Field label="Wochentag für Tracking"><Select value={f.rank_weekday} onChange={e => set('rank_weekday', e.target.value)}>{['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'].map((d, i) => <option key={i} value={i}>{d}</option>)}</Select></Field>
          <Field label="Ab Stunde (UTC)"><Input type="number" min="0" max="23" value={f.rank_hour_utc} onChange={e => set('rank_hour_utc', e.target.value)} /></Field>
          <Field label="Standardgerät neuer Websites"><Select value={f.default_device} onChange={e => set('default_device', e.target.value)}><option value="desktop">Desktop</option><option value="mobile">Mobil</option></Select></Field>
          <Field label="Cache Suchvolumen / Labs (Tage)"><div className="flex gap-2"><Input type="number" value={f.cache_days_volume} onChange={e => set('cache_days_volume', e.target.value)} /><Input type="number" value={f.cache_days_labs} onChange={e => set('cache_days_labs', e.target.value)} /></div></Field>
        </div>
      </Panel>
      <div className="lg:col-span-2"><ErrorBox error={err} className="mb-2" /><Button variant="primary" icon={Save} busy={busy} onClick={save}>Speichern</Button></div>
    </div>
  );
}

function Credentials({ s, onSaved }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Panel title="DataForSEO-Zugangsdaten" info="Werden AES-256-GCM-verschlüsselt in der Datenbank gespeichert. Alternativ DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD als Umgebungsvariablen in Coolify setzen (haben Vorrang).">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">Status: {s.dfs_configured ? <Badge tone="green">konfiguriert ({s.dfs_source === 'env' ? 'Coolify-Umgebungsvariable' : 'Einstellungen'})</Badge> : <Badge tone="amber">nicht konfiguriert</Badge>}{s.dfs_login_hint && <span className="font-mono text-xs muted">{s.dfs_login_hint}</span>}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="API-Login (E-Mail)"><Input autoComplete="off" value={login} onChange={e => setLogin(e.target.value)} /></Field>
        <Field label="API-Passwort" hint="Nicht das Konto-Passwort – das API-Passwort aus dem DataForSEO-Dashboard"><Input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" icon={Save} disabled={!login || !password} onClick={async () => { try { await put('/api/settings/dataforseo', { login, password }); setLogin(''); setPassword(''); toast('Zugangsdaten gespeichert'); onSaved(); } catch (e) { toast(e.message, 'error'); } }}>Speichern</Button>
        <Button icon={PlugZap} busy={busy} disabled={!s.dfs_configured && s.dfs_mode !== 'test'} onClick={async () => { setBusy(true); try { setTest(await post('/api/settings/dataforseo/test')); } catch (e) { setTest({ error: e.message }); } finally { setBusy(false); } }}>Verbindung testen (kostenlos)</Button>
        {s.dfs_source === 'settings' && <Button variant="danger" icon={Trash2} onClick={async () => { await del('/api/settings/dataforseo'); onSaved(); toast('Zugangsdaten gelöscht'); }}>Löschen</Button>}
      </div>
      {test && (test.error ? <ErrorBox error={{ message: test.error }} className="mt-3" /> : <Notice tone="green" className="mt-3">Verbindung OK ({test.mode}){test.login ? ` · Konto ${test.login}` : ''}{test.balance != null ? ` · Guthaben ${usd(test.balance, 2)}` : ''}{test.note ? ` · ${test.note}` : ''}</Notice>)}
    </Panel>
  );
}

function Account() {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const sessions = useApi('/api/auth/sessions');
  const toast = useToast();
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Passwort ändern">
        <div className="space-y-3">
          <Field label="Aktuelles Passwort"><Input type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} /></Field>
          <Field label="Neues Passwort" hint="Mindestens 12 Zeichen"><Input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} /></Field>
          <Button variant="primary" disabled={!cur || next.length < 12} onClick={async () => { try { await post('/api/auth/password', { current: cur, next }); setCur(''); setNext(''); toast('Passwort geändert – andere Sitzungen wurden abgemeldet'); sessions.reload(); } catch (e) { toast(e.message, 'error'); } }}>Passwort ändern</Button>
        </div>
      </Panel>
      <Panel title="Aktive Sitzungen" actions={<Button size="sm" icon={LogOut} onClick={async () => { const r = await post('/api/auth/sessions/revoke-others'); toast(`${r.revoked} Sitzung(en) beendet`); sessions.reload(); }}>Andere abmelden</Button>} bodyClass="">
        {sessions.loading ? <LoadingRows rows={2} /> : <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">{(sessions.data || []).map(x => <li key={x.id} className="px-3.5 py-2 text-xs"><div className="flex items-center gap-2"><span className="font-medium">{x.ip}</span>{x.current && <Badge tone="green">diese Sitzung</Badge>}<span className="ml-auto muted">aktiv {dateTime(x.last_seen)}</span></div><div className="truncate muted">{x.user_agent}</div></li>)}</ul>}
      </Panel>
    </div>
  );
}

function System() {
  const logs = useApi('/api/system/logs');
  const jobs = useApi('/api/system/jobs', { poll: 10000 });
  return (
    <div className="space-y-3">
      <Panel title="Hintergrundjobs" bodyClass="">
        <DataTable rows={jobs.data} loading={jobs.loading} pageSize={25} filters={[{ key: 's', label: 'Status', options: ['queued', 'running', 'done', 'error'].map(v => ({ value: v, label: v })), fn: (r, v) => r.status === v }]}
          columns={[{ key: 'created_at', label: 'Erstellt', render: r => <span className="text-xs">{dateTime(r.created_at)}</span> }, { key: 'type', label: 'Typ', render: r => <span className="font-mono text-xs">{r.type}</span> }, { key: 'status', label: 'Status', render: r => <Badge tone={{ done: 'green', error: 'red', running: 'violet', queued: 'blue' }[r.status]}>{r.status}</Badge> }, { key: 'attempts', label: 'Versuche', align: 'right' }, { key: 'last_error', label: 'Fehler', render: r => <span className="line-clamp-2 text-xs text-red-600">{r.last_error}</span> }]} />
      </Panel>
      <Panel title="Fehler- und Ereignisprotokoll" bodyClass="">
        <DataTable rows={logs.data} loading={logs.loading} pageSize={50} searchKeys={['message']} filters={[{ key: 'l', label: 'Level', options: ['error', 'warn', 'info'].map(v => ({ value: v, label: v })), fn: (r, v) => r.level === v }]}
          columns={[{ key: 'created_at', label: 'Zeit', render: r => <span className="text-xs">{dateTime(r.created_at)}</span> }, { key: 'level', label: 'Level', render: r => <Badge tone={{ error: 'red', warn: 'amber', info: 'zinc' }[r.level]}>{r.level}</Badge> }, { key: 'message', label: 'Meldung', render: r => <div><div>{r.message}</div>{r.context && <div className="line-clamp-2 font-mono text-[11px] muted">{JSON.stringify(r.context)}</div>}</div> }]} />
      </Panel>
    </div>
  );
}

export default function SettingsPage() {
  const [tab, setTab] = useState('general');
  const { data, error, reload } = useApi('/api/settings');
  return (
    <>
      <PageHeader crumbs={[{ label: 'Verwaltung' }, { label: 'Einstellungen' }]} title="Einstellungen" description="Budget, Datenquellen, Zugangsdaten, Konto und Systemprotokolle." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'general', label: 'Allgemein' }, { id: 'creds', label: 'API-Zugangsdaten' }, { id: 'account', label: 'Konto & Sicherheit' }, { id: 'system', label: 'System' }]} />
      <ErrorBox error={error} onRetry={reload} />
      {!data ? (tab === 'account' ? <Account /> : tab === 'system' ? <System /> : <LoadingRows />) : (
        <>
          {tab === 'general' && <General s={data} onSaved={reload} />}
          {tab === 'creds' && <div className="grid gap-3 lg:grid-cols-2"><Credentials s={data} onSaved={reload} />
            <Panel title="Google Search Console (optional)"><p className="text-[13px] muted">Die Search Console wird nicht benötigt. Pro Website kann eine GSC-Property hinterlegt werden; der OAuth-Abruf von Klick- und Impressionsdaten ist vorbereitet, aber noch nicht aktiviert (siehe offene Funktionen in der README).</p></Panel></div>}
          {tab === 'account' && <Account />}
          {tab === 'system' && <System />}
        </>
      )}
    </>
  );
}
