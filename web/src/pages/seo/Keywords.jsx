import { useState } from 'react';
import { Plus, Telescope, BarChart3, RefreshCw, Trash2, Eye, EyeOff } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, PaidAction, siteCrumbs } from '../../components/common.jsx';
import { Badge, Button, DataTable, Dialog, EmptyState, EstimateBadge, Field, Input, PageHeader, Panel, Position, Sparkline, Tabs, TestBadge, Textarea, Toggle, useToast, Tip } from '../../components/ui.jsx';
import { post, patch } from '../../lib/api.js';
import { num, path, ago } from '../../lib/format.js';

const SOURCE = { manual: ['manuell', 'zinc'], dataforseo_ranked: ['DataForSEO', 'blue'], gap: ['Gap', 'violet'], test: ['Test', 'red'] };

export default function Keywords() {
  const { site } = useWorkspace();
  const [tab, setTab] = useState('tracked');
  const [add, setAdd] = useState(false);
  const [text, setText] = useState('');
  const [sel, setSel] = useState(new Set());
  const [editUrl, setEditUrl] = useState(null);
  const toast = useToast();
  const { data, loading, error, reload, setData } = useApi(site ? `/api/sites/${site.id}/keywords` : null);
  if (!site) return <NoSite />;
  const rows = (data || []).filter(k => tab === 'all' || (tab === 'tracked' ? k.tracked : !k.tracked));
  const save = async () => {
    const list = text.split(/\n|,/).map(s => s.trim()).filter(Boolean);
    try { const r = await post(`/api/sites/${site.id}/keywords`, { keywords: list }); toast(`${r.added} Keyword(s) hinzugefügt`); setText(''); setAdd(false); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  const bulk = async action => {
    try { await post('/api/keywords/bulk', { ids: [...sel], action }); setSel(new Set()); reload(); toast('Aktualisiert'); } catch (e) { toast(e.message, 'error'); }
  };
  const toggle = async k => {
    try { const r = await patch(`/api/keywords/${k.id}`, { tracked: !k.tracked }); setData(d => d.map(x => x.id === k.id ? { ...x, ...r } : x)); } catch (e) { toast(e.message, 'error'); }
  };
  const columns = [
    { key: 'keyword', label: 'Keyword', render: k => <div className="flex items-center gap-1.5"><span className="font-medium">{k.keyword}</span>{k.source !== 'manual' && <Badge tone={SOURCE[k.source]?.[1]}>{SOURCE[k.source]?.[0]}</Badge>}</div> },
    { key: 'search_volume', label: 'Suchvolumen', align: 'right', info: 'Geschätztes monatliches Suchvolumen (DataForSEO / Google Ads). Schätzwert.', render: k => k.search_volume == null ? <span className="muted">–</span> : <span className="inline-flex items-center gap-1">{num(k.search_volume)}{k.volume_source === 'test' && <TestBadge label="T" />}</span> },
    { key: 'cpc', label: 'CPC', align: 'right', render: k => k.cpc != null ? `${Number(k.cpc).toFixed(2)} €` : '–' },
    { key: 'last_position', label: 'Position', align: 'right', sort: k => k.last_position ?? 999, render: k => <Position value={k.last_position} /> },
    { key: 'trend', label: 'Verlauf', sort: false, render: k => <span className="text-[var(--color-seo)]"><Sparkline values={(k.history || []).map(h => h.position)} invert /></span>, info: 'Letzte bis zu 12 Messungen (oben = besser).' },
    { key: 'last_url', label: 'Rankende URL / Ziel', className: 'max-w-[240px]', render: k => (
      <button className="block max-w-full truncate text-left font-mono text-xs hover:underline" onClick={e => { e.stopPropagation(); setEditUrl({ ...k, value: k.target_url || '' }); }} title="Ziel-URL festlegen">
        {k.target_url ? <><Badge tone="violet">Ziel</Badge> {path(k.target_url)}</> : k.last_url ? path(k.last_url) : <span className="muted">Ziel festlegen…</span>}
      </button>) },
    { key: 'labs_position', label: 'Labs-Pos.', align: 'right', info: 'Position laut DataForSEO Labs (Datenbankstand, nicht tagesaktuell).', render: k => <Position value={k.labs_position} /> },
    { key: 'last_checked', label: 'Geprüft', render: k => <span className="text-xs muted">{ago(k.last_checked)}</span> },
    { key: 'tracked', label: 'Tracking', sort: k => (k.tracked ? 1 : 0), render: k => <span onClick={e => e.stopPropagation()}><Toggle checked={k.tracked} onChange={() => toggle(k)} /></span> }
  ];
  const tracked = (data || []).filter(k => k.tracked).length;
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'SEO Intelligence', to: '/seo' }, 'Keywords')} title="Keywords" badge={<EstimateBadge />}
        description="Manuelle Keywords, automatisch recherchierte Ranking-Keywords (DataForSEO Labs) und Suchvolumen. Getrackte Keywords werden wöchentlich geprüft."
        actions={<>
          <PaidAction siteId={site.id} action="keyword_research" limit={100} icon={Telescope} label="Ranking-Keywords recherchieren"
            onRun={async () => { const r = await post(`/api/sites/${site.id}/keywords/research`, { limit: 100 }); toast(`${r.found} Keywords gefunden${r.cached ? ' (aus Cache)' : ''}`); setTab('found'); reload(); }} />
          <PaidAction siteId={site.id} action="search_volume" icon={BarChart3} label="Suchvolumen abrufen"
            onRun={async () => { const r = await post(`/api/sites/${site.id}/keywords/volume`); toast(r.test ? 'Testvolumen gesetzt' : r.requested ? `Suchvolumen für ${r.requested} Keywords angefragt – Ergebnis folgt in wenigen Minuten` : `${r.reused} aus Cache übernommen`); reload(); }} />
          <PaidAction siteId={site.id} action="rank_check" icon={RefreshCw} label="Rankings jetzt prüfen"
            onRun={async () => { const r = await post(`/api/sites/${site.id}/rankings/check`); toast(`${r.queued} Abfragen eingeplant – Ergebnisse in wenigen Minuten`); }} />
          <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Keywords</Button>
        </>} />
      <Tabs value={tab} onChange={t => { setTab(t); setSel(new Set()); }} tabs={[
        { id: 'tracked', label: 'Getrackt', count: tracked },
        { id: 'found', label: 'Gefunden, nicht getrackt', count: (data || []).length - tracked },
        { id: 'all', label: 'Alle', count: data?.length }
      ]} />
      <Panel bodyClass="">
        <DataTable rows={rows} columns={columns} loading={loading} error={error} onRetry={reload} selectable selected={sel} onSelect={setSel} pageSize={100}
          searchKeys={['keyword', 'last_url', 'target_url']} initialSort={{ key: 'search_volume', dir: 'desc' }}
          filters={[{ key: 'src', label: 'Quelle', options: Object.entries(SOURCE).map(([v, [l]]) => ({ value: v, label: l })), fn: (k, v) => k.source === v },
            { key: 'pos', label: 'Position', options: [{ value: '3', label: 'Top 3' }, { value: '10', label: 'Top 10' }, { value: '20', label: '11–20' }, { value: 'none', label: 'ohne Ranking' }], fn: (k, v) => v === 'none' ? !k.last_position : v === '20' ? k.last_position > 10 && k.last_position <= 20 : k.last_position && k.last_position <= Number(v) }]}
          toolbar={sel.size > 0 && <div className="flex items-center gap-1.5"><span className="text-xs muted">{sel.size} gewählt</span>
            <Button size="sm" icon={Eye} onClick={() => bulk('track')}>Tracken</Button><Button size="sm" icon={EyeOff} onClick={() => bulk('untrack')}>Nicht tracken</Button><Button size="sm" variant="danger" icon={Trash2} onClick={() => bulk('delete')}>Löschen</Button></div>}
          empty={<EmptyState title={tab === 'tracked' ? 'Noch keine getrackten Keywords' : 'Keine Keywords'} action={<Button icon={Plus} onClick={() => setAdd(true)}>Keywords hinzufügen</Button>}>Füge Keywords manuell hinzu oder lass bekannte Ranking-Keywords über DataForSEO recherchieren.</EmptyState>} />
      </Panel>
      <Dialog open={add} onClose={() => setAdd(false)} title="Keywords hinzufügen" footer={<><Button onClick={() => setAdd(false)}>Abbrechen</Button><Button variant="primary" onClick={save} disabled={!text.trim()}>Hinzufügen & tracken</Button></>}>
        <Field label="Ein Keyword pro Zeile" hint="Maximal 500 auf einmal. Neue Keywords werden automatisch getrackt."><Textarea rows={8} value={text} onChange={e => setText(e.target.value)} placeholder={'zahnarzt stuttgart\nimplantate stuttgart kosten'} /></Field>
      </Dialog>
      <Dialog open={!!editUrl} onClose={() => setEditUrl(null)} title={`Ziel-URL für „${editUrl?.keyword}“`}
        footer={<><Button onClick={() => setEditUrl(null)}>Abbrechen</Button><Button variant="primary" onClick={async () => { const r = await patch(`/api/keywords/${editUrl.id}`, { target_url: editUrl.value || null }); setData(d => d.map(x => x.id === r.id ? { ...x, ...r } : x)); setEditUrl(null); }}>Speichern</Button></>}>
        <Field label="Ziel-URL" hint="Seite, die für dieses Keyword ranken soll. Leer = automatisch die rankende URL verwenden."><Input value={editUrl?.value || ''} onChange={e => setEditUrl({ ...editUrl, value: e.target.value })} placeholder={site.url} /></Field>
        {editUrl?.last_url && <p className="mt-2 text-xs muted">Aktuell rankt: <Tip content={editUrl.last_url}><span className="font-mono">{path(editUrl.last_url)}</span></Tip></p>}
      </Dialog>
    </>
  );
}
