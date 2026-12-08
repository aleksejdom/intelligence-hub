import { useSearchParams } from 'react-router-dom';
import { PencilLine, ExternalLink } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, TaskTable, siteCrumbs } from '../../components/common.jsx';
import { Badge, Button, DataTable, Drawer, EmptyState, ExternalUrl, LoadingRows, PageHeader, Panel, ScoreBadge, Position, Tip, ErrorBox } from '../../components/ui.jsx';
import { num, path, dateTime } from '../../lib/format.js';

function KV({ k, v, mono }) {
  return <div className="grid grid-cols-[140px_1fr] gap-2 border-b border-zinc-100 py-1.5 text-[13px] last:border-0 dark:border-zinc-800"><span className="text-xs muted">{k}</span><span className={mono ? 'break-all font-mono text-xs' : 'break-words'}>{v ?? <span className="muted">–</span>}</span></div>;
}

function PageDetail({ id, onClose }) {
  const { data, loading, error, setData } = useApi(id ? `/api/pages/${id}` : null);
  const p = data?.page;
  return (
    <Drawer open={!!id} onClose={onClose} title={p ? path(p.url) : 'Seite'} actions={p && <a href={p.url} target="_blank" rel="noreferrer"><Button size="sm" icon={ExternalLink}>Öffnen</Button></a>}>
      {loading && !data ? <LoadingRows /> : error ? <ErrorBox error={error} /> : p && (
        <div className="space-y-5">
          <section>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide muted">Onpage</h3>
            <KV k="Statuscode" v={<Badge tone={p.status_code === 200 ? 'green' : p.status_code >= 400 ? 'red' : 'amber'}>{p.status_code ?? p.error}</Badge>} />
            <KV k="Indexierbar" v={p.indexable ? 'Ja' : 'Nein'} />
            <KV k="Title" v={p.title && `${p.title} (${p.title.length} Zeichen)`} />
            <KV k="Meta-Description" v={p.meta_description && `${p.meta_description} (${p.meta_description.length} Zeichen)`} />
            <KV k="Canonical" v={p.canonical} mono />
            <KV k="Meta Robots" v={[p.meta_robots, p.x_robots_tag && 'X-Robots-Tag: ' + p.x_robots_tag].filter(Boolean).join(' · ') || null} />
            <KV k="Sprache" v={p.lang} />
            <KV k="Wörter" v={num(p.word_count)} />
            <KV k="Klicktiefe" v={p.depth ?? 'nur über Sitemap'} />
            <KV k="Strukturierte Daten" v={(p.schema_types || []).map(t => <Badge key={t} className="mr-1">{t}</Badge>)} />
            <KV k="Bilder" v={`${num(p.images_total)} gesamt, ${(p.images_no_alt || []).length} ohne alt`} />
            <KV k="GEO-Seitenscore" v={<ScoreBadge score={data.geoScore} />} />
            {data.wp && <KV k="WordPress" v={<span className="flex flex-wrap items-center gap-2">ID {data.wp.wp_id} · {data.wp.post_type}{data.wp.builder && <Badge>{data.wp.builder}</Badge>}{data.wp.edit_url && <a href={data.wp.edit_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline"><PencilLine className="size-3" />Editor</a>}</span>} />}
          </section>
          <section>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide muted">Überschriftenstruktur</h3>
            {(p.headings || []).length ? <ol className="space-y-0.5 text-[13px]">{p.headings.slice(0, 60).map((h, i) => <li key={i} style={{ paddingLeft: (h.level - 1) * 14 }}><span className="mr-1.5 font-mono text-[11px] muted">H{h.level}</span>{h.text || <em className="muted">(leer)</em>}</li>)}</ol> : <p className="text-[13px] muted">Keine Überschriften.</p>}
          </section>
          {data.keywords?.length > 0 && <section><h3 className="mb-1 text-xs font-medium uppercase tracking-wide muted">Zugeordnete Keywords</h3><div className="flex flex-wrap gap-1.5">{data.keywords.map(k => <Badge key={k.id}>{k.keyword} · Pos. {k.last_position ?? '–'}</Badge>)}</div></section>}
          <section>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide muted">Links ({num(p.links_internal)} intern, {num(p.links_external)} extern)</h3>
            <div className="max-h-56 overflow-auto rounded border border-zinc-100 dark:border-zinc-800">
              <table className="w-full text-xs">
                <tbody>{(p.links || []).slice(0, 200).map((l, i) => <tr key={i} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800"><td className="px-2 py-1"><Badge tone={l.internal ? 'zinc' : 'violet'}>{l.internal ? 'intern' : 'extern'}</Badge></td><td className="px-2 py-1 break-all">{l.href}</td><td className="px-2 py-1">{l.text}</td><td className="px-2 py-1 text-right">{l.status ? <Badge tone={l.status >= 400 ? 'red' : l.status >= 300 ? 'amber' : 'green'}>{l.status}</Badge> : ''}{l.nofollow && <Badge>nofollow</Badge>}</td></tr>)}</tbody>
              </table>
            </div>
            {data.linkedFrom?.length > 0 && <p className="mt-1.5 text-xs muted">Verlinkt von: {data.linkedFrom.slice(0, 8).map(l => path(l.from)).join(', ')}</p>}
          </section>
          <section>
            <h3 className="mb-1 text-xs font-medium uppercase tracking-wide muted">Aufgaben für diese URL</h3>
            <div className="card"><TaskTable tasks={data.tasks} onChange={t => setData(d => ({ ...d, tasks: d.tasks.map(x => x.id === t.id ? { ...x, ...t } : x) }))} showModule /></div>
          </section>
        </div>
      )}
    </Drawer>
  );
}

export default function Pages() {
  const { site } = useWorkspace();
  const [sp, setSp] = useSearchParams();
  const { data, loading, error, reload } = useApi(site ? `/api/sites/${site.id}/pages` : null);
  if (!site) return <NoSite />;
  const columns = [
    { key: 'url', label: 'URL', className: 'max-w-[320px]', render: p => <div className="min-w-0"><div className="truncate font-mono text-xs" title={p.url}>{path(p.url)}</div>{p.title && <div className="truncate text-xs muted">{p.title}</div>}</div> },
    { key: 'status_code', label: 'Status', render: p => <Badge tone={p.error ? 'red' : p.status_code === 200 ? 'green' : p.status_code >= 400 ? 'red' : 'amber'}>{p.status_code ?? 'Fehler'}</Badge> },
    { key: 'indexable', label: 'Index', sort: p => (p.indexable ? 1 : 0), render: p => p.indexable ? <Badge tone="green">ja</Badge> : <Tip content={p.robots_blocked ? 'robots.txt' : p.meta_robots || (p.canonical && p.canonical !== p.url ? 'Canonical auf andere URL' : 'kein HTML / Status ≠ 200')}><Badge>nein</Badge></Tip> },
    { key: 'depth', label: 'Tiefe', align: 'right', info: 'Klicks ab Startseite. „–“ = nur über Sitemap gefunden.' },
    { key: 'title_len', label: 'Title', align: 'right', sort: p => p.title?.length ?? -1, render: p => p.title ? <span className={p.title.length > 60 || p.title.length < 25 ? 'text-amber-600' : ''}>{p.title.length}</span> : <span className="text-red-600">0</span>, info: 'Zeichenanzahl des Title-Tags (Ziel ca. 30–60).' },
    { key: 'desc_len', label: 'Desc.', align: 'right', sort: p => p.meta_description?.length ?? -1, render: p => p.meta_description ? <span className={p.meta_description.length > 160 || p.meta_description.length < 70 ? 'text-amber-600' : ''}>{p.meta_description.length}</span> : <span className="text-red-600">0</span> },
    { key: 'h1', label: 'H1', align: 'right', sort: p => p.h1?.length ?? 0, render: p => <span className={(p.h1?.length || 0) !== 1 && p.is_html ? 'text-amber-600' : ''}>{p.h1?.length ?? 0}</span> },
    { key: 'word_count', label: 'Wörter', align: 'right', render: p => num(p.word_count) },
    { key: 'links_internal', label: 'Links int.', align: 'right' },
    { key: 'images_no_alt', label: 'ohne Alt', align: 'right', render: p => p.images_no_alt ? <span className="text-amber-600">{p.images_no_alt}</span> : '0' },
    { key: 'schema_types', label: 'Schema', sort: p => p.schema_types?.length || 0, render: p => p.schema_types?.length ? <span className="line-clamp-1 text-xs">{p.schema_types.join(', ')}</span> : <span className="muted">–</span> },
    { key: 'open_tasks', label: 'Aufgaben', align: 'right', render: p => p.open_tasks ? <Badge tone="blue">{p.open_tasks}</Badge> : '0' }
  ];
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'SEO Intelligence', to: '/seo' }, 'Seitenanalyse')} title="Seitenanalyse" description={data?.crawl ? `Alle URLs des letzten Crawls vom ${dateTime(data.crawl.finished_at)}. Klick auf eine Zeile zeigt Details, Links und Aufgaben.` : 'Onpage-Daten aller gecrawlten URLs.'} />
      <Panel bodyClass="">
        <DataTable rows={data?.pages} columns={columns} loading={loading} error={error} onRetry={reload} onRowClick={p => setSp({ page: p.id })} pageSize={100}
          searchKeys={['url', 'title', 'meta_description']}
          filters={[
            { key: 'st', label: 'Status', options: [{ value: '2', label: '2xx' }, { value: '3', label: '3xx' }, { value: '4', label: '4xx/5xx/Fehler' }], fn: (p, v) => v === '4' ? (p.error || p.status_code >= 400) : String(p.status_code || '').startsWith(v) },
            { key: 'ix', label: 'Indexierbar', options: [{ value: 'y', label: 'ja' }, { value: 'n', label: 'nein' }], fn: (p, v) => (v === 'y') === !!p.indexable },
            { key: 'is', label: 'Problem', options: [{ value: 'title', label: 'Title fehlt' }, { value: 'desc', label: 'Description fehlt' }, { value: 'h1', label: 'H1 ≠ 1' }, { value: 'alt', label: 'Bilder ohne Alt' }, { value: 'thin', label: '< 250 Wörter' }, { value: 'orph', label: 'nur Sitemap' }], fn: (p, v) => p.is_html && ({ title: !p.title, desc: !p.meta_description, h1: (p.h1?.length || 0) !== 1, alt: p.images_no_alt > 0, thin: (p.word_count || 0) < 250, orph: p.depth == null }[v]) }
          ]}
          empty={<EmptyState title="Noch keine Seiten">Starte einen Crawl im SEO Dashboard oder im Website-Audit.</EmptyState>} />
      </Panel>
      <PageDetail id={sp.get('page')} onClose={() => setSp({})} />
    </>
  );
}
