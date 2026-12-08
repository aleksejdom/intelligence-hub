import { useState } from 'react';
import { Download, KeyRound, RefreshCw, Ban, Copy, PencilLine } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { Badge, Button, Confirm, DataTable, Dialog, Drawer, EmptyState, Notice, PageHeader, Panel, Tip, useToast, Dot } from '../../components/ui.jsx';
import { del, post } from '../../lib/api.js';
import { ago, dateTime, path } from '../../lib/format.js';

function ContentDrawer({ site, onClose }) {
  const { data, loading } = useApi(site ? `/api/sites/${site.id}/wp/content` : null);
  return (
    <Drawer open={!!site} onClose={onClose} title={`WordPress-Inhalte · ${site?.name || ''}`}>
      <div className="card">
        <DataTable rows={data} loading={loading} searchKeys={['url', 'title', 'post_type', 'builder']} pageSize={100}
          filters={[{ key: 't', label: 'Typ', options: [...new Set((data || []).map(d => d.post_type))].map(v => ({ value: v, label: v })), fn: (r, v) => r.post_type === v },
            { key: 'b', label: 'Builder', options: [...new Set((data || []).map(d => d.builder).filter(Boolean))].map(v => ({ value: v, label: v })), fn: (r, v) => r.builder === v }]}
          columns={[
            { key: 'title', label: 'Titel', render: r => <div><div className="font-medium">{r.title || '(ohne Titel)'}</div><div className="font-mono text-[11px] muted">{path(r.url)}</div></div> },
            { key: 'post_type', label: 'Typ', render: r => <Badge>{r.post_type}</Badge> },
            { key: 'builder', label: 'Builder', render: r => r.builder ? <Badge tone="violet">{r.builder}</Badge> : '–' },
            { key: 'seo_plugin', label: 'SEO', render: r => r.seo_plugin ? <Tip content={`Title: ${r.seo?.title || '–'}\nDescription: ${r.seo?.description || '–'}\nFokus-Keyword: ${r.seo?.focus_keyword || '–'}`}><Badge tone="blue">{r.seo_plugin}</Badge></Tip> : '–' },
            { key: 'acf_fields', label: 'ACF', align: 'right', render: r => r.acf_fields ?? '–' },
            { key: 'changed_at', label: 'Geändert', render: r => <span className="text-xs muted">{ago(r.modified_gmt)}</span> },
            { key: 'edit', label: '', sort: false, render: r => r.edit_url && <a href={r.edit_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline"><PencilLine className="size-3" />Editor</a> }
          ]} />
      </div>
    </Drawer>
  );
}

export default function WordPress() {
  const { reload: reloadWs } = useWorkspace();
  const { data, loading, error, reload } = useApi('/api/wp/connections', { poll: 30000 });
  const [key, setKey] = useState(null);
  const [revoke, setRevoke] = useState(null);
  const [content, setContent] = useState(null);
  const toast = useToast();
  const gen = async s => { try { const r = await post(`/api/sites/${s.id}/wp-key`); setKey({ site: s, key: r.key }); reload(); reloadWs(); } catch (e) { toast(e.message, 'error'); } };
  const columns = [
    { key: 'name', label: 'Website', render: s => <div><div className="font-medium">{s.name}</div><div className="text-xs muted">{s.client_name} · {s.url}</div></div> },
    { key: 'status', label: 'Status', sort: s => (s.wp_connected_at ? 2 : s.wp_key_prefix ? 1 : 0), render: s => s.wp_connected_at ? <span className="flex items-center gap-1.5 text-xs"><Dot tone="green" />verbunden</span> : s.wp_key_prefix ? <span className="flex items-center gap-1.5 text-xs"><Dot tone="amber" />Schlüssel erstellt</span> : <span className="flex items-center gap-1.5 text-xs muted"><Dot />nicht verbunden</span> },
    { key: 'wp_key_prefix', label: 'Schlüssel', render: s => s.wp_key_prefix ? <span className="font-mono text-xs">{s.wp_key_prefix}…</span> : '–' },
    { key: 'wp_info', label: 'WordPress', sort: false, render: s => s.wp_info ? <Tip content={Object.entries(s.wp_info.integrations || {}).filter(([, v]) => v).map(([k, v]) => `${k}${typeof v === 'string' ? ' ' + v : ''}`).join(', ') || 'keine Integrationen erkannt'}><span className="text-xs">WP {s.wp_info.wp_version} · Plugin {s.wp_info.plugin_version}</span></Tip> : '–' },
    { key: 'items', label: 'Inhalte', align: 'right', render: s => s.items ? <button className="underline" onClick={() => setContent(s)}>{s.items}</button> : '0' },
    { key: 'wp_last_sync', label: 'Letzte Synchronisierung', render: s => <span className="text-xs">{s.wp_last_sync ? dateTime(s.wp_last_sync) : '–'}{s.wp_sync_requested && <Badge tone="amber" className="ml-1">angefordert</Badge>}</span> },
    { key: 'wp_last_seen', label: 'Zuletzt gemeldet', render: s => <span className="text-xs muted">{ago(s.wp_last_seen)}</span> },
    { key: 'actions', label: '', sort: false, render: s => <span className="flex justify-end gap-1">
      <Button size="sm" icon={KeyRound} onClick={() => gen(s)}>{s.wp_key_prefix ? 'Neuer Schlüssel' : 'Schlüssel erstellen'}</Button>
      {s.wp_connected_at && <Button size="sm" icon={RefreshCw} onClick={async () => { const r = await post(`/api/sites/${s.id}/wp-sync-request`); toast(r.note); reload(); }}>Sync anfordern</Button>}
      {s.wp_key_prefix && <Button size="sm" variant="danger" icon={Ban} onClick={() => setRevoke(s)}>Widerrufen</Button>}
    </span> }
  ];
  return (
    <>
      <PageHeader crumbs={[{ label: 'Verwaltung' }, { label: 'WordPress-Verbindungen' }]} title="WordPress-Verbindungen"
        description="Optionale Verbindung über das Plugin „Intelligence Hub Connector“ (nur Lesezugriff). Die Analyse öffentlicher Websites funktioniert auch ohne Plugin."
        actions={<a href="/downloads/intelligence-hub-connector.zip"><Button icon={Download} variant="primary">Plugin herunterladen</Button></a>} />
      <Notice tone="zinc" className="mb-3">So verbindest du eine Website: 1. Schlüssel erstellen · 2. Plugin in WordPress installieren und aktivieren · 3. unter <em>Werkzeuge → Intelligence Hub</em> Server-URL <code className="kbd">{location.origin}</code> und Schlüssel eintragen · 4. „Verbindung testen“ und „Verbindung herstellen“.</Notice>
      <Panel bodyClass="">
        <DataTable rows={data} columns={columns} loading={loading} error={error} onRetry={reload} searchKeys={['name', 'client_name', 'url']}
          empty={<EmptyState title="Noch keine Websites">Lege zuerst unter „Kunden & Websites“ eine Website an.</EmptyState>} />
      </Panel>
      <Dialog open={!!key} onClose={() => setKey(null)} title={`Verbindungsschlüssel für ${key?.site.name}`} footer={<Button variant="primary" onClick={() => setKey(null)}>Fertig</Button>}>
        {key && <div className="space-y-3 text-[13px]">
          <Notice tone="amber">Der Schlüssel wird nur jetzt angezeigt und ist im Hub nur als Hash gespeichert. Ein vorheriger Schlüssel ist damit ungültig.</Notice>
          <div className="flex items-center gap-2"><code className="flex-1 break-all rounded-md border border-zinc-200 bg-zinc-50 p-2 font-mono text-xs dark:border-zinc-800 dark:bg-zinc-950">{key.key}</code><Button icon={Copy} onClick={() => { navigator.clipboard.writeText(key.key); toast('Kopiert'); }}>Kopieren</Button></div>
          <p className="text-xs muted">Server-URL für das Plugin: <code className="kbd">{location.origin}</code></p>
        </div>}
      </Dialog>
      <Confirm open={!!revoke} onClose={() => setRevoke(null)} danger confirmLabel="Widerrufen" title="Verbindung widerrufen?" onConfirm={async () => { await del(`/api/sites/${revoke.id}/wp-key`); reload(); toast('Schlüssel widerrufen'); }}>
        Das Plugin auf <strong>{revoke?.url}</strong> kann sich danach nicht mehr verbinden. Bereits synchronisierte Inhalte bleiben gespeichert.
      </Confirm>
      <ContentDrawer site={content} onClose={() => setContent(null)} />
    </>
  );
}
