import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Building2, ListChecks, Gauge, ScanSearch, FileText, KeyRound, TrendingUp, Swords, GitCompareArrows, Lightbulb,
  Sparkles, ShieldCheck, Bot, MessageSquareText, Users, AtSign, Link2, Puzzle, FileBarChart, Plug, Wallet, Settings,
  Search, Moon, Sun, Monitor, LogOut, Menu, ChevronsUpDown, Check, Globe
} from 'lucide-react';
import { useWorkspace } from './Workspace.jsx';
import { cx } from './ui.jsx';
import { api, post } from '../lib/api.js';

export const NAV = [
  { group: 'Workspace', items: [
    { to: '/', label: 'Übersicht', icon: LayoutDashboard, end: true },
    { to: '/clients', label: 'Kunden & Websites', icon: Building2 },
    { to: '/tasks', label: 'Aufgaben', icon: ListChecks }
  ] },
  { group: 'SEO Intelligence', tone: 'seo', items: [
    { to: '/seo', label: 'SEO Dashboard', icon: Gauge, end: true },
    { to: '/seo/audit', label: 'Website-Audit', icon: ScanSearch },
    { to: '/seo/pages', label: 'Seitenanalyse', icon: FileText },
    { to: '/seo/keywords', label: 'Keywords', icon: KeyRound },
    { to: '/seo/rankings', label: 'Rankings', icon: TrendingUp },
    { to: '/seo/competitors', label: 'Wettbewerber', icon: Swords },
    { to: '/seo/gaps', label: 'Keyword-Gaps', icon: GitCompareArrows },
    { to: '/seo/opportunities', label: 'Optimierungspotenziale', icon: Lightbulb }
  ] },
  { group: 'GEO Intelligence', tone: 'geo', items: [
    { to: '/geo', label: 'GEO Dashboard', icon: Sparkles, end: true },
    { to: '/geo/audit', label: 'GEO Audit', icon: ShieldCheck },
    { to: '/geo/visibility', label: 'KI-Sichtbarkeit', icon: Bot },
    { to: '/geo/prompts', label: 'Prompt Monitoring', icon: MessageSquareText },
    { to: '/geo/competitors', label: 'Wettbewerber', icon: Users },
    { to: '/geo/mentions', label: 'Erwähnungen', icon: AtSign },
    { to: '/geo/citations', label: 'Zitierte Quellen', icon: Link2 },
    { to: '/geo/gaps', label: 'Content-Gaps', icon: Puzzle }
  ] },
  { group: 'Verwaltung', items: [
    { to: '/reports', label: 'Berichte', icon: FileBarChart },
    { to: '/wordpress', label: 'WordPress-Verbindungen', icon: Plug },
    { to: '/costs', label: 'API & Kosten', icon: Wallet },
    { to: '/settings', label: 'Einstellungen', icon: Settings }
  ] }
];

function SiteSwitcher() {
  const { clients, site, setSiteId } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState('');
  const ref = useRef(null);
  const nav = useNavigate();
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const list = (clients || []).map(c => ({ ...c, sites: c.sites.filter(s => !f || `${c.name} ${s.name} ${s.url}`.toLowerCase().includes(f.toLowerCase())) })).filter(c => c.sites.length);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(o => !o)} aria-haspopup="listbox" aria-expanded={open}
        className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md border border-zinc-200 bg-white px-2 text-left text-[13px] hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800 md:w-72">
        <Globe className="size-3.5 shrink-0 text-zinc-400" />
        {site ? <span className="min-w-0 flex-1 truncate"><span className="muted">{site.client_name} /</span> {site.name}</span> : <span className="flex-1 muted">Website wählen</span>}
        <ChevronsUpDown className="size-3.5 shrink-0 text-zinc-400" />
      </button>
      {open && (
        <div className="card absolute left-0 top-9 z-40 w-80 p-1 shadow-lg">
          <input autoFocus value={f} onChange={e => setF(e.target.value)} placeholder="Kunde oder Website suchen…" className="input mb-1 h-7 text-xs" />
          <div className="max-h-80 overflow-auto" role="listbox">
            {list.map(c => (
              <div key={c.id}>
                <div className="px-2 pb-0.5 pt-2 text-[11px] font-medium uppercase tracking-wide muted">{c.name}</div>
                {c.sites.map(s => (
                  <button key={s.id} role="option" aria-selected={site?.id === s.id} onClick={() => { setSiteId(s.id); setOpen(false); }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-zinc-100 dark:hover:bg-zinc-800">
                    <span className="min-w-0 flex-1"><span className="block truncate">{s.name}</span><span className="block truncate text-[11px] muted">{s.url}</span></span>
                    {site?.id === s.id && <Check className="size-3.5" />}
                  </button>
                ))}
              </div>
            ))}
            {!list.length && <div className="px-2 py-3 text-xs muted">Keine Websites gefunden.</div>}
          </div>
          <button onClick={() => { setOpen(false); nav('/clients'); }} className="mt-1 w-full rounded border-t border-zinc-100 px-2 py-1.5 text-left text-xs muted hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800">Kunden & Websites verwalten →</button>
        </div>
      )}
    </div>
  );
}

function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [res, setRes] = useState([]);
  const [idx, setIdx] = useState(0);
  const nav = useNavigate();
  const { setSiteId } = useWorkspace();
  useEffect(() => {
    const h = e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => {
    if (term.length < 2) { setRes([]); return; }
    const c = new AbortController();
    const t = setTimeout(() => api(`/api/search?q=${encodeURIComponent(term)}`, { signal: c.signal }).then(r => { setRes(r.results); setIdx(0); }).catch(() => {}), 180);
    return () => { clearTimeout(t); c.abort(); };
  }, [term]);
  const go = r => {
    if (r.site_id) setSiteId(r.site_id);
    const to = { client: '/clients', site: '/seo', page: `/seo/pages?page=${r.id}`, keyword: '/seo/keywords', task: r.module === 'geo' ? '/geo/audit' : '/tasks' }[r.type];
    setOpen(false); setTerm('');
    nav(to);
  };
  const TYPE = { client: 'Kunde', site: 'Website', page: 'Seite', keyword: 'Keyword', task: 'Aufgabe' };
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex h-8 items-center gap-2 rounded-md border border-zinc-200 bg-white px-2 text-[13px] muted hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800 md:w-64">
        <Search className="size-3.5" /><span className="hidden flex-1 text-left md:inline">Suchen…</span><span className="kbd hidden md:inline">⌘K</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-zinc-950/40 p-4 pt-[12vh]" onMouseDown={e => e.target === e.currentTarget && setOpen(false)}>
          <div className="card w-full max-w-xl overflow-hidden shadow-2xl">
            <div className="flex items-center gap-2 border-b border-zinc-100 px-3 dark:border-zinc-800">
              <Search className="size-4 text-zinc-400" />
              <input autoFocus value={term} onChange={e => setTerm(e.target.value)} placeholder="Kunden, Websites, Seiten, Keywords, Aufgaben…"
                onKeyDown={e => { if (e.key === 'Escape') setOpen(false); if (e.key === 'ArrowDown') setIdx(i => Math.min(i + 1, res.length - 1)); if (e.key === 'ArrowUp') setIdx(i => Math.max(i - 1, 0)); if (e.key === 'Enter' && res[idx]) go(res[idx]); }}
                className="h-11 flex-1 bg-transparent text-sm outline-none" aria-label="Globale Suche" />
              <span className="kbd">Esc</span>
            </div>
            <div className="max-h-96 overflow-auto p-1">
              {term.length < 2 && <div className="px-3 py-6 text-center text-xs muted">Mindestens 2 Zeichen eingeben.</div>}
              {term.length >= 2 && !res.length && <div className="px-3 py-6 text-center text-xs muted">Keine Treffer für „{term}“.</div>}
              {res.map((r, i) => (
                <button key={r.type + r.id} onClick={() => go(r)} onMouseEnter={() => setIdx(i)} className={cx('flex w-full items-center gap-3 rounded px-2.5 py-2 text-left', i === idx && 'bg-zinc-100 dark:bg-zinc-800')}>
                  <span className="w-16 shrink-0 text-[11px] muted">{TYPE[r.type]}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px]">{r.label}</span>{r.sub && <span className="block truncate text-[11px] muted">{r.sub}</span>}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useWorkspace();
  const next = { system: 'light', light: 'dark', dark: 'system' }[theme];
  const Icon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const label = { system: 'System', light: 'Hell', dark: 'Dunkel' }[theme];
  return <button onClick={() => setTheme(next)} title={`Farbschema: ${label}`} aria-label={`Farbschema: ${label}, wechseln`} className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"><Icon className="size-4" /></button>;
}

export default function Layout() {
  const [mobile, setMobile] = useState(false);
  const loc = useLocation();
  const { user } = useWorkspace();
  useEffect(() => setMobile(false), [loc.pathname]);
  const logout = async () => { await post('/api/auth/logout').catch(() => {}); location.href = '/'; };
  return (
    <div className="flex min-h-screen">
      <aside className={cx('fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-zinc-200 bg-zinc-50 transition-transform dark:border-zinc-800 dark:bg-zinc-950 lg:translate-x-0', mobile ? 'translate-x-0 shadow-xl' : '-translate-x-full')}>
        <div className="flex h-12 items-center gap-2 px-3.5">
          <div className="flex size-6 items-center justify-center rounded-md bg-zinc-900 text-[11px] font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">IH</div>
          <div className="text-[13px] font-semibold tracking-tight">Intelligence Hub</div>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label="Hauptnavigation">
          {NAV.map(g => (
            <div key={g.group} className="mt-3 first:mt-1">
              <div className="mb-0.5 flex items-center gap-1.5 px-2 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                {g.tone && <span className={cx('size-1.5 rounded-full', g.tone === 'seo' ? 'bg-[var(--color-seo)]' : 'bg-[var(--color-geo)]')} />}{g.group}
              </div>
              {g.items.map(i => (
                <NavLink key={i.to} to={i.to} end={i.end}
                  className={({ isActive }) => cx('flex h-7 items-center gap-2 rounded-md px-2 text-[13px] transition-colors', isActive ? 'bg-white font-medium text-zinc-900 shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-800' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100')}>
                  <i.icon className="size-3.5 shrink-0" /><span className="truncate">{i.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="flex items-center gap-1 border-t border-zinc-200 p-2 dark:border-zinc-800">
          <div className="min-w-0 flex-1 truncate px-1 text-xs muted" title={user?.email}>{user?.email}</div>
          <ThemeToggle />
          <button onClick={logout} title="Abmelden" aria-label="Abmelden" className="inline-flex size-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800"><LogOut className="size-4" /></button>
        </div>
      </aside>
      {mobile && <div className="fixed inset-0 z-30 bg-zinc-950/30 lg:hidden" onClick={() => setMobile(false)} />}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="no-print sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-zinc-200 bg-zinc-50/85 px-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/85 md:px-5">
          <button className="inline-flex size-8 items-center justify-center rounded-md lg:hidden" onClick={() => setMobile(true)} aria-label="Menü öffnen"><Menu className="size-4" /></button>
          <SiteSwitcher />
          <div className="ml-auto flex items-center gap-1.5"><GlobalSearch /></div>
        </header>
        <main className="print-full mx-auto w-full max-w-[1400px] flex-1 px-3 py-5 md:px-6"><Outlet /></main>
      </div>
    </div>
  );
}
