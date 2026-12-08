import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import { Badge, DataTable, EmptyState, PageHeader, Panel } from '../../components/ui.jsx';
import { ago, PROVIDER_LABEL } from '../../lib/format.js';
import { ModeBadge } from './Dashboard.jsx';

export function MentionTable({ rows, loading, error, reload, filterType }) {
  const data = filterType ? (rows || []).filter(r => r.type === filterType) : rows;
  return (
    <DataTable rows={data} rowKey={r => r.name + r.type} loading={loading} error={error} onRetry={reload} searchKeys={['name']} initialSort={{ key: 'n', dir: 'desc' }}
      columns={[
        { key: 'name', label: 'Unternehmen / Marke', render: r => <span className="font-medium">{r.name}</span> },
        { key: 'type', label: 'Typ', render: r => <Badge tone={r.type === 'brand' ? 'green' : 'amber'}>{r.type === 'brand' ? 'Eigene Marke' : 'Wettbewerber'}</Badge> },
        { key: 'n', label: 'Erwähnungen', align: 'right' },
        { key: 'providers', label: 'Plattformen', sort: false, render: r => <span className="text-xs">{r.providers.map(p => PROVIDER_LABEL[p]).join(', ')}</span> },
        { key: 'modes', label: 'Datenart', sort: false, render: r => <span className="flex flex-wrap gap-1">{r.modes.map(m => <ModeBadge key={m} mode={m} />)}</span> },
        { key: 'last_seen', label: 'Zuletzt', render: r => <span className="text-xs muted">{ago(r.last_seen)}</span> }
      ]}
      empty={<EmptyState title="Noch keine Erwähnungen">Erwähnungen werden aus erfassten KI-Antworten anhand der Markennamen (Website-Einstellungen) und Wettbewerber-Domains erkannt.</EmptyState>} />
  );
}

export default function Mentions() {
  const { site } = useWorkspace();
  const m = useApi(site ? `/api/sites/${site.id}/geo/mentions` : null);
  if (!site) return <NoSite />;
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'GEO Intelligence', to: '/geo' }, 'Erwähnungen')} title="Erwähnungen"
        description={`Nennungen von Unternehmen und Marken in KI-Antworten. Erkannte Markenbegriffe: ${(site.brand_terms || []).join(', ') || site.name}.`} />
      <Panel bodyClass=""><MentionTable rows={m.data} loading={m.loading} error={m.error} reload={m.reload} /></Panel>
    </>
  );
}
