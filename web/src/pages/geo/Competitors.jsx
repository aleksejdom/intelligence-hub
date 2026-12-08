import { Link } from 'react-router-dom';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import { Badge, DataTable, EmptyState, Notice, PageHeader, Panel } from '../../components/ui.jsx';
import { MentionTable } from './Mentions.jsx';

export default function GeoCompetitors() {
  const { site } = useWorkspace();
  const comps = useApi(site ? `/api/sites/${site.id}/competitors` : null);
  const m = useApi(site ? `/api/sites/${site.id}/geo/mentions` : null);
  const c = useApi(site ? `/api/sites/${site.id}/geo/citations` : null);
  if (!site) return <NoSite />;
  const domains = new Set((comps.data || []).map(x => x.domain));
  const compCites = Object.values((c.data || []).filter(x => x.domain && [...domains].some(d => x.domain === d || x.domain.endsWith('.' + d))).reduce((acc, x) => {
    acc[x.domain] = acc[x.domain] || { domain: x.domain, n: 0, urls: 0 }; acc[x.domain].n += x.n; acc[x.domain].urls++; return acc;
  }, {}));
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'GEO Intelligence', to: '/geo' }, 'Wettbewerber')} title="Wettbewerber-Monitoring (GEO)"
        description="Wie oft Wettbewerber in KI-Antworten erwähnt oder als Quelle zitiert werden. Wettbewerber werden gemeinsam mit dem SEO-Modul gepflegt." />
      {!comps.data?.length && <Notice tone="amber" className="mb-3">Noch keine Wettbewerber hinterlegt. <Link to="/seo/competitors" className="underline">Wettbewerber hinzufügen</Link></Notice>}
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Erwähnungen von Wettbewerbern" bodyClass=""><MentionTable rows={m.data} loading={m.loading} error={m.error} reload={m.reload} filterType="competitor" /></Panel>
        <Panel title="Zitate von Wettbewerber-Domains" bodyClass="">
          <DataTable rows={compCites} rowKey={r => r.domain} loading={c.loading} columns={[{ key: 'domain', label: 'Domain', render: r => <span className="font-medium">{r.domain}</span> }, { key: 'n', label: 'Zitate', align: 'right' }, { key: 'urls', label: 'Verschiedene URLs', align: 'right' }]}
            empty={<EmptyState title="Keine Zitate von Wettbewerbern">Noch wurden keine Wettbewerber-URLs in erfassten Antworten zitiert.</EmptyState>} />
        </Panel>
      </div>
      <p className="mt-2 text-xs muted">Grundlage sind ausschließlich erfasste Antworten; <Badge tone="red">Testdaten</Badge> sind in den Datenart-Spalten gekennzeichnet.</p>
    </>
  );
}
