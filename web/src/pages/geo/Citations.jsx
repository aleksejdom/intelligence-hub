import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import { Badge, DataTable, EmptyState, ExternalUrl, PageHeader, Panel, Tip } from '../../components/ui.jsx';
import { ago, host, PROVIDER_LABEL } from '../../lib/format.js';
import { ModeBadge } from './Dashboard.jsx';

export default function Citations() {
  const { site } = useWorkspace();
  const c = useApi(site ? `/api/sites/${site.id}/geo/citations` : null);
  if (!site) return <NoSite />;
  const own = host(site.url);
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'GEO Intelligence', to: '/geo' }, 'Zitierte Quellen')} title="Zitierte Quellen"
        description="Alle in KI-Antworten zitierten Quellen mit vollständiger URL. Sofern die Datenquelle es liefert, wird der zugehörige Textabschnitt angezeigt." />
      <Panel bodyClass="">
        <DataTable rows={c.data} rowKey={r => r.url} loading={c.loading} error={c.error} onRetry={c.reload} searchKeys={['url', 'domain', 'segment']} initialSort={{ key: 'n', dir: 'desc' }} pageSize={100}
          filters={[{ key: 'o', label: 'Quelle', options: [{ value: 'own', label: 'Eigene Website' }, { value: 'other', label: 'Fremde Websites' }], fn: (r, v) => (v === 'own') === (r.domain === own || r.domain?.endsWith('.' + own)) }]}
          columns={[
            { key: 'url', label: 'URL', className: 'max-w-[380px]', render: r => <div><ExternalUrl url={r.url} className="text-xs" /><div className="text-[11px] muted">{r.domain}{(r.domain === own || r.domain?.endsWith('.' + own)) && <Badge tone="green" className="ml-1">eigene Website</Badge>}</div></div> },
            { key: 'n', label: 'Zitate', align: 'right' },
            { key: 'segment', label: 'Textabschnitt', className: 'min-w-[260px]', sort: false, render: r => r.segment ? <Tip content={r.segment}><span className="line-clamp-2 text-xs muted">„{r.segment}“</span></Tip> : <span className="text-xs muted">nicht verfügbar</span> },
            { key: 'providers', label: 'Plattformen', sort: false, render: r => <span className="text-xs">{r.providers.map(p => PROVIDER_LABEL[p]).join(', ')}</span> },
            { key: 'modes', label: 'Datenart', sort: false, render: r => <span className="flex flex-wrap gap-1">{r.modes.map(m => <ModeBadge key={m} mode={m} />)}</span> },
            { key: 'last_seen', label: 'Zuletzt', render: r => <span className="text-xs muted">{ago(r.last_seen)}</span> }
          ]}
          empty={<EmptyState title="Noch keine zitierten Quellen">Quellen werden aus erfassten KI-Antworten extrahiert.</EmptyState>} />
      </Panel>
    </>
  );
}
