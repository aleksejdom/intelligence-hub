import { Link } from 'react-router-dom';
import { useApi } from '../../lib/hooks.js';
import { Badge, DataTable, Notice, PageHeader, Panel, Stat, Tip } from '../../components/ui.jsx';
import { BudgetLine } from '../Overview.jsx';
import { dateTime, usd, num } from '../../lib/format.js';

const FEATURE = { rank_tracking: 'Ranking-Tracking', keyword_research: 'Keyword-Recherche', search_volume: 'Suchvolumen', competitor_research: 'Wettbewerber', keyword_gap: 'Keyword-Gap', geo_chatgpt: 'GEO · ChatGPT', geo_gemini: 'GEO · Gemini', geo_perplexity: 'GEO · Perplexity', geo_google_ai_overview: 'GEO · AI Overviews' };
const STATUS = { billed: ['abgerechnet', 'zinc'], reserved: ['reserviert', 'amber'], released: ['freigegeben', 'zinc'], cached: ['Cache', 'green'] };

export default function Costs() {
  const { data, loading, error, reload } = useApi('/api/costs', { poll: 30000 });
  const d = data;
  const weeklySerp = d ? d.projection.serp_units / 10 * d.pricing.serp_standard_per_10 * 4.35 : null;
  return (
    <>
      <PageHeader crumbs={[{ label: 'Verwaltung' }, { label: 'API & Kosten' }]} title="API & Kosten"
        description="Zentrale Kostenkontrolle für DataForSEO: Verbrauch pro Projekt und Funktion, Budget, Reservierungen offener Aufgaben und Cache-Treffer." />
      {d?.mode === 'test' && <Notice tone="red" className="mb-3">Testmodus aktiv – Abfragen erzeugen Testdaten ohne Kosten (nicht im Budget enthalten).</Notice>}
      {d?.mode === 'unconfigured' && <Notice tone="amber" className="mb-3">DataForSEO ist nicht konfiguriert. <Link className="underline" to="/settings">Zugangsdaten hinterlegen</Link></Notice>}
      {d?.alerts?.length > 0 && <Notice tone={d.alerts.some(a => a.threshold >= 100) ? 'red' : 'amber'} className="mb-3">Budgetwarnungen diesen Monat: {d.alerts.map(a => `${a.pool.toUpperCase()} ${a.threshold} %`).join(', ')}{d.seo.blocked && ' – neue kostenpflichtige SEO-Abfragen sind gesperrt.'}</Notice>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label={`Verbrauch ${d?.seo.month || ''}`} value={d ? usd(d.seo.billed + d.geo.billed, 4) : '–'} sub="abgerechnet (SEO + GEO)" />
        <Stat label="Reserviert" value={d ? usd(d.seo.reserved + d.geo.reserved, 4) : '–'} info="Gestartete, noch nicht abgerechnete Abfragen – werden bei der Budgetprüfung berücksichtigt." />
        <Stat label="Verbleibend SEO" value={d ? usd(d.seo.remaining, 2) : '–'} sub={d ? `${d.seo.pct} % von ${usd(d.seo.budget, 2)}` : ''} tone={d?.seo.pct >= 80 ? 'red' : undefined} />
        <Stat label="Verbleibend GEO" value={d ? usd(d.geo.remaining, 2) : '–'} sub={d?.geo.budget ? `${d.geo.pct} % von ${usd(d.geo.budget, 2)}` : 'nicht freigegeben'} />
        <Stat label="Prognose Ranking-Tracking" value={weeklySerp != null ? usd(weeklySerp, 3) : '–'} sub={d ? `${num(d.projection.tracked_keywords)} Keywords · wöchentlich` : ''} info="Geschätzte Monatskosten für das wöchentliche Ranking-Tracking aller Projekte (Standard-Queue)." />
      </div>
      <div className="mb-3 grid gap-3 lg:grid-cols-2">
        <Panel title="Budgetauslastung">{d && <div className="space-y-3"><BudgetLine b={d.seo} label="SEO" /><BudgetLine b={d.geo} label="GEO (separat freizugeben)" /><p className="text-xs muted">Warnungen bei 50, 80 und 100 %. Bei 100 % werden neue kostenpflichtige Abfragen automatisch gesperrt.</p></div>}</Panel>
        <Panel title="Kostenschätzungen (Preisbasis)" info="Konservative Schätzwerte für die Vorab-Kalkulation. Abgerechnet wird der von DataForSEO gemeldete Betrag.">
          {d && <ul className="space-y-1 text-[13px]">
            <li className="flex justify-between"><span>SERP Standard je 10 Ergebnisse</span><span className="tabular-nums">{usd(d.pricing.serp_standard_per_10)}</span></li>
            <li className="flex justify-between"><span>Suchvolumen je Task (≤ 1.000 Keywords)</span><span className="tabular-nums">{usd(d.pricing.search_volume_task)}</span></li>
            <li className="flex justify-between"><span>DataForSEO Labs je Task + je Datensatz</span><span className="tabular-nums">{usd(d.pricing.labs_base)} + {usd(d.pricing.labs_per_item)}</span></li>
            <li className="flex justify-between"><span>LLM-Antwort (GEO)</span><span className="tabular-nums">≈ {usd(d.pricing.llm_response)}</span></li>
          </ul>}
        </Panel>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Nach Kundenprojekt" bodyClass="">
          <DataTable rows={d?.bySite} rowKey={r => (r.site_id || 'none') + r.budget_pool} loading={loading} error={error} onRetry={reload}
            columns={[{ key: 'site_name', label: 'Website', render: r => r.site_name ? <span>{r.site_name}<span className="block text-xs muted">{r.client_name}</span></span> : <span className="muted">ohne Projekt</span> }, { key: 'budget_pool', label: 'Pool', render: r => <Badge tone={r.budget_pool === 'seo' ? 'blue' : 'teal'}>{r.budget_pool.toUpperCase()}</Badge> }, { key: 'requests', label: 'Abfragen', align: 'right' }, { key: 'cache_hits', label: 'Cache', align: 'right' }, { key: 'cost', label: 'Kosten', align: 'right', render: r => usd(r.cost) }]} />
        </Panel>
        <Panel title="Nach Funktion" bodyClass="">
          <DataTable rows={d?.byFeature} rowKey={r => r.feature + r.budget_pool} loading={loading}
            columns={[{ key: 'feature', label: 'Funktion', render: r => FEATURE[r.feature] || r.feature }, { key: 'requests', label: 'Abfragen', align: 'right' }, { key: 'cache_hits', label: 'Cache', align: 'right' }, { key: 'cost', label: 'Kosten', align: 'right', render: r => usd(r.cost) }]} />
        </Panel>
      </div>
      <Panel title="Letzte Abfragen" className="mt-3" bodyClass="">
        <DataTable rows={d?.recent} loading={loading} searchKeys={['feature', 'endpoint', 'site_name']}
          columns={[
            { key: 'created_at', label: 'Zeit', render: r => <span className="text-xs">{dateTime(r.created_at)}</span> },
            { key: 'site_name', label: 'Website' },
            { key: 'feature', label: 'Funktion', render: r => FEATURE[r.feature] || r.feature },
            { key: 'endpoint', label: 'Endpunkt', render: r => <span className="font-mono text-[11px]">{r.endpoint}</span> },
            { key: 'status', label: 'Status', render: r => <span className="flex items-center gap-1"><Badge tone={STATUS[r.status]?.[1]}>{STATUS[r.status]?.[0]}</Badge>{r.is_test && <Badge tone="red">Test</Badge>}</span> },
            { key: 'cost_estimate', label: 'Schätzung', align: 'right', render: r => usd(r.cost_estimate) },
            { key: 'cost_actual', label: 'Tatsächlich', align: 'right', render: r => r.note ? <Tip content={r.note}><span>{usd(r.cost_actual)}</span></Tip> : usd(r.cost_actual) }
          ]} />
      </Panel>
    </>
  );
}
