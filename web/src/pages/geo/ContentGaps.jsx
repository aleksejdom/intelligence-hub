import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, siteCrumbs } from '../../components/common.jsx';
import { Badge, DataTable, EmptyState, ExternalUrl, PageHeader, Panel, Stat } from '../../components/ui.jsx';
import { num } from '../../lib/format.js';
import { ModeBadge } from './Dashboard.jsx';

export default function ContentGaps() {
  const { site } = useWorkspace();
  const g = useApi(site ? `/api/sites/${site.id}/geo/content-gaps` : null);
  if (!site) return <NoSite />;
  const topics = g.data?.topics || [];
  const missing = topics.filter(t => !t.covered);
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'GEO Intelligence', to: '/geo' }, 'Content-Gaps')} title="Content-Gaps"
        description="Themen aus Keywords und Prompts ohne passende Seite (Title/Überschriften) sowie Fremdquellen, die KI-Systeme statt deiner Website zitieren." />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Themen gesamt" value={num(topics.length)} />
        <Stat label="Nicht abgedeckt" value={num(missing.length)} tone={missing.length ? 'red' : undefined} />
        <Stat label="Abdeckung" value={topics.length ? `${Math.round(((topics.length - missing.length) / topics.length) * 100)} %` : '–'} />
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Panel title="Themenabdeckung" className="lg:col-span-2" bodyClass="">
          <DataTable rows={topics} rowKey={t => t.type + t.topic} loading={g.loading} error={g.error} onRetry={g.reload} searchKeys={['topic']}
            filters={[{ key: 'c', label: 'Abdeckung', options: [{ value: 'n', label: 'nicht abgedeckt' }, { value: 'y', label: 'abgedeckt' }], fn: (t, v) => (v === 'y') === t.covered }]}
            columns={[
              { key: 'topic', label: 'Thema', render: t => <span className="font-medium">{t.topic}</span> },
              { key: 'type', label: 'Herkunft', render: t => <Badge>{t.type === 'keyword' ? 'Keyword' : 'Prompt'}</Badge> },
              { key: 'volume', label: 'Volumen', align: 'right', info: 'Geschätztes Suchvolumen (sofern vorhanden)', render: t => num(t.volume) },
              { key: 'covered', label: 'Status', sort: t => (t.covered ? 1 : 0), render: t => t.covered ? <Badge tone="green">abgedeckt</Badge> : <Badge tone="red">Lücke</Badge> },
              { key: 'url', label: 'Passende Seite', className: 'max-w-[260px]', render: t => t.url ? <ExternalUrl url={t.url} className="text-xs" /> : <span className="text-xs muted">Seite oder Abschnitt erstellen</span> }
            ]}
            empty={<EmptyState title="Keine Themen">Lege Keywords oder Prompts mit Thema an und crawle die Website.</EmptyState>} />
        </Panel>
        <Panel title="Häufig zitierte Fremdquellen" info="Domains, die in erfassten KI-Antworten zitiert wurden – Hinweise auf Inhalte, die KI-Systeme bevorzugen." bodyClass="">
          {!(g.data?.citedDomains || []).length ? <EmptyState title="Noch keine Daten">Erscheint nach erfassten KI-Antworten.</EmptyState> : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">{g.data.citedDomains.map(d => <li key={d.domain} className="flex items-center gap-2 px-3.5 py-2 text-[13px]"><span className="flex-1 truncate">{d.domain}</span>{d.has_test && <ModeBadge mode="test" />}<span className="tabular-nums muted">{d.n}×</span></li>)}</ul>
          )}
        </Panel>
      </div>
    </>
  );
}
