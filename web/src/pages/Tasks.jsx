import { useState } from 'react';
import { Download } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { useWorkspace } from '../components/Workspace.jsx';
import { NoSite, TaskTable, siteCrumbs } from '../components/common.jsx';
import { Button, PageHeader, Panel, Tabs, Toggle } from '../components/ui.jsx';

export default function Tasks({ module }) {
  const { site } = useWorkspace();
  const [scope, setScope] = useState(module ? 'site' : 'site');
  const [status, setStatus] = useState('open,in_progress');
  const [mod, setMod] = useState(module || '');
  const siteFilter = scope === 'site' && site ? `&siteId=${site.id}` : '';
  const { data, loading, error, reload, setData } = useApi((scope === 'all' || site) ? `/api/tasks?status=${status}${siteFilter}${mod ? '&module=' + mod : ''}` : null);
  if (scope === 'site' && !site) return <NoSite />;
  const title = module === 'seo' ? 'Optimierungspotenziale' : 'Aufgaben';
  const counts = { all: data?.length };
  return (
    <>
      <PageHeader crumbs={module ? siteCrumbs(site, { label: 'SEO Intelligence', to: '/seo' }, title) : [{ label: 'Workspace' }, { label: 'Aufgaben' }]} title={title}
        description={module ? 'Priorisierte SEO-Optimierungsaufgaben: was wo zu tun ist – die Umsetzung erfolgt durch dich (keine KI-Texte).' : 'Alle SEO- und GEO-Aufgaben mit URL, Zustand, Empfehlung, Begründung, Priorität und Status.'}
        actions={<>
          {!module && <Toggle checked={scope === 'all'} onChange={v => setScope(v ? 'all' : 'site')} label="Alle Websites" />}
          {site && scope === 'site' && <a href={`/api/tasks/export.csv?siteId=${site.id}`}><Button icon={Download}>CSV-Export</Button></a>}
        </>} />
      <Tabs value={status} onChange={setStatus} tabs={[
        { id: 'open,in_progress', label: 'Offen & in Arbeit', count: status === 'open,in_progress' ? counts.all : undefined },
        { id: 'done', label: 'Erledigt' }, { id: 'ignored', label: 'Ignoriert' }, { id: 'all', label: 'Alle' }
      ]} />
      {!module && (
        <div className="mb-3 flex gap-1">
          {[['', 'SEO & GEO'], ['seo', 'Nur SEO'], ['geo', 'Nur GEO']].map(([v, l]) => (
            <Button key={v} size="sm" variant={mod === v ? 'primary' : 'secondary'} onClick={() => setMod(v)}>{l}</Button>
          ))}
        </div>
      )}
      <Panel bodyClass="">
        <TaskTable tasks={data} loading={loading} error={error} onRetry={reload} showSite={scope === 'all'} showModule={!module}
          onChange={t => setData(d => d.map(x => x.id === t.id ? { ...x, ...t } : x))}
          emptyText={{ title: 'Keine Aufgaben in dieser Ansicht', body: 'Starte einen Crawl unter „Kunden & Websites“ oder „Website-Audit“, um Aufgaben zu erzeugen.' }} />
      </Panel>
    </>
  );
}
