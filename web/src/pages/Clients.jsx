import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Globe, Plus, Trash2, Pencil, Play } from 'lucide-react';
import { useWorkspace } from '../components/Workspace.jsx';
import { Badge, Button, Confirm, Dialog, EmptyState, ErrorBox, Field, IconButton, Input, PageHeader, Panel, Select, Toggle, LoadingRows, useToast } from '../components/ui.jsx';
import { del, patch, post } from '../lib/api.js';
import { ago } from '../lib/format.js';

const COUNTRIES = [
  { code: 2276, name: 'Germany', label: 'Deutschland' },
  { code: 2040, name: 'Austria', label: 'Österreich' },
  { code: 2756, name: 'Switzerland', label: 'Schweiz' }
];

function SiteDialog({ open, onClose, clientId, site, onSaved }) {
  const [f, setF] = useState(() => site ? { ...site, brand: (site.brand_terms || []).join(', '), wphosts: (site.wp_allowed_hosts || []).join(', ') } : { name: '', url: '', brand: '', location_code: 2276, location_name: 'Germany', device: 'desktop', rank_depth: 20, rank_frequency: 'weekly', crawl_limit: 500, respect_robots: true, language_code: 'de', wphosts: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setError(null);
    const body = { client_id: clientId, name: f.name, url: f.url, brand_terms: f.brand.split(',').map(s => s.trim()).filter(Boolean), location_code: Number(f.location_code), location_name: f.location_name, device: f.device, rank_depth: Number(f.rank_depth), rank_frequency: f.rank_frequency, crawl_limit: Number(f.crawl_limit), respect_robots: f.respect_robots, language_code: f.language_code, wp_allowed_hosts: (f.wphosts || '').split(',').map(s => s.trim()).filter(Boolean) };
    try { const s = site ? await patch(`/api/sites/${site.id}`, body) : await post('/api/sites', body); onSaved(s); onClose(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} title={site ? 'Website bearbeiten' : 'Website hinzufügen'} wide
      footer={<><Button onClick={onClose}>Abbrechen</Button><Button variant="primary" busy={busy} onClick={save} disabled={!f.name || !f.url}>Speichern</Button></>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Name"><Input value={f.name} onChange={e => set('name', e.target.value)} placeholder="z. B. Praxis Dr. Muster" /></Field>
        <Field label="Website-URL" hint="Öffentlich erreichbare Startseite (https://…)"><Input value={f.url} onChange={e => set('url', e.target.value)} placeholder="https://www.beispiel.de" /></Field>
        <Field label="Marken-/Firmennamen" hint="Kommagetrennt – für die Erkennung von Erwähnungen in KI-Antworten"><Input value={f.brand} onChange={e => set('brand', e.target.value)} placeholder="Praxis Dr. Muster, Dr. Muster" /></Field>
        <Field label="Land" hint="Für Rankings, Suchvolumen und DataForSEO Labs">
          <Select value={f.location_code} onChange={e => { const c = COUNTRIES.find(x => x.code === Number(e.target.value)); set('location_code', c.code); if (!f.location_name?.includes(',')) set('location_name', c.name); }}>
            {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
          </Select>
        </Field>
        <Field label="Standort für Rankings (optional)" hint="DataForSEO-Location, z. B. „Stuttgart,Baden-Wurttemberg,Germany“ – leer = ganzes Land">
          <Input value={f.location_name?.includes(',') ? f.location_name : ''} onChange={e => set('location_name', e.target.value.trim() || COUNTRIES.find(c => c.code === Number(f.location_code))?.name)} placeholder="Stuttgart,Baden-Wurttemberg,Germany" />
        </Field>
        <Field label="Gerät"><Select value={f.device} onChange={e => set('device', e.target.value)}><option value="desktop">Desktop</option><option value="mobile">Mobil</option></Select></Field>
        <Field label="Sprache"><Select value={f.language_code} onChange={e => set('language_code', e.target.value)}><option value="de">Deutsch</option><option value="en">Englisch</option></Select></Field>
        <Field label="Ergebnistiefe Rankings" hint="Top 20 Standard; mehr kostet mehr"><Select value={f.rank_depth} onChange={e => set('rank_depth', e.target.value)}>{[10, 20, 30, 50, 100].map(d => <option key={d} value={d}>Top {d}</option>)}</Select></Field>
        <Field label="Ranking-Tracking"><Select value={f.rank_frequency} onChange={e => set('rank_frequency', e.target.value)}><option value="weekly">Wöchentlich</option><option value="off">Nur manuell</option></Select></Field>
        <Field label="Max. Seiten pro Crawl"><Input type="number" min="1" max="5000" value={f.crawl_limit} onChange={e => set('crawl_limit', e.target.value)} /></Field>
        <Field label="Zusätzliche WordPress-Adressen (optional)" hint="Kommagetrennt, z. B. staging.beispiel.de – nur nötig, wenn WordPress unter einer anderen Domain läuft als die Website" className="md:col-span-2"><Input value={f.wphosts} onChange={e => set('wphosts', e.target.value)} placeholder="staging.beispiel.de, wp.beispiel.de" /></Field>
        <div className="flex items-end pb-1"><Toggle checked={f.respect_robots} onChange={v => set('respect_robots', v)} label="robots.txt beim Crawlen beachten" /></div>
      </div>
      <ErrorBox error={error} className="mt-3" />
    </Dialog>
  );
}

export default function Clients() {
  const { clients, reload, setSiteId, error } = useWorkspace();
  const [name, setName] = useState('');
  const [siteDlg, setSiteDlg] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [editClient, setEditClient] = useState(null);
  const toast = useToast();
  const nav = useNavigate();
  const addClient = async e => {
    e.preventDefault();
    try { await post('/api/clients', { name }); setName(''); reload(); toast('Kunde angelegt'); } catch (err) { toast(err.message, 'error'); }
  };
  const crawl = async s => {
    try { await post(`/api/sites/${s.id}/crawl`); setSiteId(s.id); toast('Crawl gestartet'); nav('/seo/audit'); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <>
      <PageHeader crumbs={[{ label: 'Workspace' }, { label: 'Kunden & Websites' }]} title="Kunden & Websites" description="Eine gemeinsame Website-Verwaltung für SEO und GEO." />
      <form onSubmit={addClient} className="card mb-4 flex flex-wrap items-end gap-2 p-3">
        <Field label="Neuer Kunde" className="min-w-60 flex-1"><Input value={name} onChange={e => setName(e.target.value)} placeholder="Kundenname" /></Field>
        <Button variant="primary" icon={Plus} disabled={!name.trim()} type="submit">Kunde anlegen</Button>
      </form>
      <ErrorBox error={error} onRetry={reload} />
      {!clients ? <div className="card"><LoadingRows /></div> : !clients.length ? (
        <div className="card"><EmptyState icon={Building2} title="Noch keine Kunden">Lege oben deinen ersten Kunden an und füge anschließend dessen Website hinzu.</EmptyState></div>
      ) : (
        <div className="space-y-3">
          {clients.map(c => (
            <Panel key={c.id} title={<span className="flex items-center gap-2"><Building2 className="size-3.5 text-zinc-400" />{c.name}<Badge>{c.sites.length} Website{c.sites.length === 1 ? '' : 's'}</Badge></span>}
              actions={<>
                <IconButton icon={Pencil} label="Kunde umbenennen" onClick={() => setEditClient({ ...c })} />
                <IconButton icon={Trash2} label="Kunde löschen" onClick={() => setConfirm({ type: 'client', item: c })} />
                <Button size="sm" icon={Plus} onClick={() => setSiteDlg({ clientId: c.id })}>Website</Button>
              </>} bodyClass="">
              {!c.sites.length ? <div className="px-3.5 py-4 text-[13px] muted">Noch keine Website. <button className="underline" onClick={() => setSiteDlg({ clientId: c.id })}>Website hinzufügen</button></div> : (
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {c.sites.map(s => (
                    <li key={s.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                      <Globe className="size-4 text-zinc-400" />
                      <button className="min-w-0 flex-1 text-left" onClick={() => { setSiteId(s.id); nav('/seo'); }}>
                        <div className="text-[13px] font-medium">{s.name}</div>
                        <div className="truncate text-xs muted">{s.url} · {s.location_name} · {s.device === 'mobile' ? 'Mobil' : 'Desktop'} · Top {s.rank_depth} · {s.rank_frequency === 'weekly' ? 'wöchentlich' : 'manuell'}</div>
                      </button>
                      {s.wp_connected_at ? <Badge tone="green">WordPress verbunden</Badge> : <Badge>ohne Plugin</Badge>}
                      <span className="text-xs muted">seit {ago(s.created_at)}</span>
                      <Button size="sm" icon={Play} onClick={() => crawl(s)}>Crawl starten</Button>
                      <IconButton icon={Pencil} label="Website bearbeiten" onClick={() => setSiteDlg({ clientId: c.id, site: s })} />
                      <IconButton icon={Trash2} label="Website löschen" onClick={() => setConfirm({ type: 'site', item: s })} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ))}
        </div>
      )}
      {siteDlg && <SiteDialog open onClose={() => setSiteDlg(null)} clientId={siteDlg.clientId} site={siteDlg.site} onSaved={s => { reload(); setSiteId(s.id); toast('Website gespeichert'); }} />}
      <Dialog open={!!editClient} onClose={() => setEditClient(null)} title="Kunde bearbeiten"
        footer={<><Button onClick={() => setEditClient(null)}>Abbrechen</Button><Button variant="primary" onClick={async () => { try { await patch(`/api/clients/${editClient.id}`, { name: editClient.name, notes: editClient.notes || '' }); reload(); setEditClient(null); } catch (e) { toast(e.message, 'error'); } }}>Speichern</Button></>}>
        {editClient && <div className="space-y-3"><Field label="Name"><Input value={editClient.name} onChange={e => setEditClient({ ...editClient, name: e.target.value })} /></Field><Field label="Notizen"><Input value={editClient.notes || ''} onChange={e => setEditClient({ ...editClient, notes: e.target.value })} /></Field></div>}
      </Dialog>
      <Confirm open={!!confirm} onClose={() => setConfirm(null)} danger confirmLabel="Endgültig löschen" title={confirm?.type === 'client' ? 'Kunde löschen?' : 'Website löschen?'}
        onConfirm={async () => { await del(confirm.type === 'client' ? `/api/clients/${confirm.item.id}` : `/api/sites/${confirm.item.id}`); reload(); toast('Gelöscht'); }}>
        <strong>{confirm?.item.name}</strong> wird mit allen Crawls, Aufgaben, Keywords, Rankings und GEO-Daten unwiderruflich gelöscht.
      </Confirm>
    </>
  );
}
