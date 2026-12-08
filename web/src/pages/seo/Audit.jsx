import { useState } from 'react';
import { useApi } from '../../lib/hooks.js';
import { useWorkspace } from '../../components/Workspace.jsx';
import { NoSite, TaskTable, siteCrumbs } from '../../components/common.jsx';
import CrawlControl from '../../components/CrawlControl.jsx';
import { Badge, ExternalUrl, PageHeader, Panel, Stat, Tabs, Notice } from '../../components/ui.jsx';
import { num, dateTime } from '../../lib/format.js';

const GROUPS = {
  technik: { label: 'Technik & Indexierung', codes: ['fetch_error', 'http_error', 'redirect_chain', 'redirect_broken', 'temp_redirect', 'sitemap_non_indexable', 'robots_blocked', 'robots_missing', 'sitemap_missing', 'sitemap_not_in_robots', 'robots_disallow_all', 'home_noindex', 'canonical_missing', 'canonical_multiple', 'canonical_broken', 'lang_missing', 'viewport_missing', 'deep_page'] },
  onpage: { label: 'Onpage (Title, Meta, Überschriften)', codes: ['title_missing', 'title_long', 'title_short', 'title_duplicate', 'desc_missing', 'desc_long', 'desc_short', 'desc_duplicate', 'h1_missing', 'h1_multiple', 'heading_skip', 'thin_content'] },
  links: { label: 'Links & Bilder', codes: ['broken_internal_link', 'broken_external_link', 'link_to_redirect', 'http_links', 'orphan_page', 'img_alt_missing'] },
  content: { label: 'Duplikate & Struktur', codes: ['duplicate_content', 'near_duplicate', 'schema_invalid', 'schema_missing_home'] },
  keywords: { label: 'Keywords & Kannibalisierung', codes: ['kw_not_in_title', 'kw_not_in_h1', 'kw_not_in_desc', 'striking_distance', 'kw_no_ranking', 'cannibalization', 'cannibalization_onpage'] }
};

export default function SeoAudit() {
  const { site } = useWorkspace();
  const [tab, setTab] = useState('technik');
  const sid = site?.id;
  const tasks = useApi(sid ? `/api/tasks?siteId=${sid}&module=seo&status=open,in_progress` : null);
  const crawl = useApi(sid ? `/api/sites/${sid}` : null);
  const sum = useApi(sid ? `/api/sites/${sid}/seo/summary` : null);
  if (!site) return <NoSite />;
  const lc = crawl.data?.lastCrawl;
  const byGroup = Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, (tasks.data || []).filter(t => g.codes.includes(t.code))]));
  const st = lc?.stats || {};
  return (
    <>
      <PageHeader crumbs={siteCrumbs(site, { label: 'SEO Intelligence', to: '/seo' }, 'Website-Audit')} title="Website-Audit"
        description="Technischer SEO-Audit und Onpage-Analyse aller gecrawlten Unterseiten – unabhängig von der Google Search Console."
        actions={<CrawlControl siteId={sid} onDone={() => { tasks.reload(); crawl.reload(); sum.reload(); }} />} />
      {lc?.stats?.startBlocked && <Notice tone="red" className="mb-3">Die robots.txt dieser Website sperrt alle Crawler (z. B. „Disallow: /“). Deshalb wurden keine Seiten analysiert – auch Google und KI-Crawler dürfen die Seite nicht erfassen. Für einen Audit trotzdem: unter „Kunden & Websites“ die Option „robots.txt beim Crawlen beachten“ deaktivieren.</Notice>}
      {lc?.stats?.limitReached && <Notice tone="amber" className="mb-3">Seitenlimit von {site.crawl_limit} erreicht – {num(st.remainingQueue)} weitere gefundene URLs wurden nicht analysiert. Limit unter „Kunden & Websites“ erhöhen.</Notice>}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Letzter Crawl" value={lc ? (lc.status === 'complete' ? num(lc.pages_crawled) + ' URLs' : lc.status) : '–'} sub={lc ? dateTime(lc.finished_at || lc.started_at) : ''} />
        <Stat label="robots.txt" value={st.robotsStatus === 200 ? 'vorhanden' : st.robotsStatus ? `Status ${st.robotsStatus}` : '–'} />
        <Stat label="Sitemaps" value={num(lc?.sitemaps?.length)} sub={st.sitemapUrls != null ? `${num(st.sitemapUrls)} URLs enthalten` : ''} />
        <Stat label="Ø Wörter" value={num(sum.data?.pageStats?.avg_words)} sub="indexierbare Seiten" />
        <Stat label="Ø Antwortzeit" value={sum.data?.pageStats?.avg_ms ? `${num(sum.data.pageStats.avg_ms)} ms` : '–'} info="Zeit bis zur vollständigen HTML-Antwort aus Sicht des Crawlers (kein Core-Web-Vitals-Wert)." />
        <Stat label="Externe Links geprüft" value={num(st.externalChecked)} info="Stichprobe von bis zu 150 eindeutigen externen Linkzielen je Crawl." />
      </div>
      {lc?.sitemaps?.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs muted">Erkannte Sitemaps: {lc.sitemaps.map(s => <ExternalUrl key={s.url} url={s.url} className="text-xs" />)}</div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={Object.entries(GROUPS).map(([k, g]) => ({ id: k, label: g.label, count: byGroup[k].length }))} />
      <Panel bodyClass="">
        <TaskTable tasks={byGroup[tab]} loading={tasks.loading} error={tasks.error} onRetry={tasks.reload} onChange={t => tasks.setData(d => d.map(x => x.id === t.id ? { ...x, ...t } : x))}
          emptyText={{ title: lc ? 'Keine offenen Probleme in diesem Bereich' : 'Noch kein Audit durchgeführt', body: lc ? 'Hier wurden bei der letzten Prüfung keine Probleme gefunden.' : 'Starte den ersten Crawl oben rechts.' }} />
      </Panel>
      {tab === 'keywords' && <p className="mt-2 text-xs muted">Keyword-Aufgaben basieren auf getrackten Keywords, ihren Rankings und zugeordneten Zielseiten. <Badge>Kannibalisierung</Badge> wird aus mehreren rankenden URLs der letzten 60 Tage sowie aus gleich ausgerichteten Titles abgeleitet.</p>}
    </>
  );
}
