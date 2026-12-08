import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown, Info, Loader2, Search, X, CheckCircle2, FlaskConical } from 'lucide-react';

export const cx = (...c) => c.filter(Boolean).join(' ');

// ---------------- Buttons & Inputs ----------------
const BTN = {
  primary: 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white border-transparent',
  secondary: 'bg-white text-zinc-800 hover:bg-zinc-50 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:border-zinc-800 dark:hover:bg-zinc-800',
  ghost: 'bg-transparent text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 border-transparent dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
  danger: 'bg-white text-red-600 border-zinc-200 hover:bg-red-50 dark:bg-zinc-900 dark:border-zinc-800 dark:hover:bg-red-950/40'
};
export function Button({ variant = 'secondary', size = 'md', icon: Icon, busy, className, children, ...p }) {
  return (
    <button {...p} disabled={busy || p.disabled}
      className={cx('inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-7 px-2 text-xs' : 'h-8 px-3 text-[13px]', BTN[variant], className)}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : Icon ? <Icon className="size-3.5" /> : null}
      {children}
    </button>
  );
}
export const IconButton = ({ icon: Icon, label, className, ...p }) => (
  <button aria-label={label} title={label} {...p} className={cx('inline-flex size-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-100', className)}>
    <Icon className="size-4" />
  </button>
);
export const Input = ({ className, ...p }) => <input {...p} className={cx('input', className)} />;
export const Textarea = ({ className, ...p }) => <textarea {...p} className={cx('input h-auto min-h-[80px] py-2 leading-relaxed', className)} />;
export const Select = ({ className, children, ...p }) => <select {...p} className={cx('input pr-7', className)}>{children}</select>;
export function Field({ label, hint, children, className }) {
  return <label className={cx('block', className)}><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-[11px] muted">{hint}</span>}</label>;
}
export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <label className={cx('inline-flex cursor-pointer items-center gap-2 text-[13px]', disabled && 'opacity-50')}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative h-[18px] w-8 rounded-full transition-colors', checked ? 'bg-zinc-900 dark:bg-zinc-100' : 'bg-zinc-300 dark:bg-zinc-700')}>
        <span className={cx('absolute top-0.5 size-3.5 rounded-full bg-white shadow transition-all dark:bg-zinc-900', checked ? 'left-4' : 'left-0.5')} />
      </button>{label}
    </label>
  );
}

// ---------------- Badges & Tooltips ----------------
const TONES = {
  zinc: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  red: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
  teal: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300'
};
export const Badge = ({ tone = 'zinc', className, children, ...p }) => (
  <span {...p} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-px text-[11px] font-medium', TONES[tone], className)}>{children}</span>
);
export const Dot = ({ tone = 'zinc' }) => <span className={cx('inline-block size-1.5 rounded-full', { zinc: 'bg-zinc-400', green: 'bg-emerald-500', red: 'bg-red-500', amber: 'bg-amber-500', blue: 'bg-blue-500' }[tone])} />;

export function Tip({ content, children, side = 'top', className }) {
  if (!content) return children;
  return (
    <span className={cx('tip inline-flex', className)} tabIndex={0}>
      {children}
      <span role="tooltip" className={cx('tip-body pointer-events-none w-64 rounded-md border border-zinc-200 bg-white p-2.5 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-zinc-700 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
        side === 'top' ? 'bottom-full left-1/2 mb-1.5 -translate-x-1/2' : side === 'right' ? 'left-full top-0 ml-2' : 'top-full left-1/2 mt-1.5 -translate-x-1/2')}>{content}</span>
    </span>
  );
}
export const InfoTip = ({ content, side }) => <Tip content={content} side={side}><Info className="size-3.5 cursor-help text-zinc-400 hover:text-zinc-600" /></Tip>;
export const TestBadge = ({ show = true, label = 'Testdaten' }) => show ? <Tip content="Generierte Testdaten zur Funktionsprüfung – keine echten Messwerte."><Badge tone="red"><FlaskConical className="size-3" />{label}</Badge></Tip> : null;
export const EstimateBadge = () => <Tip content="Schätzwert auf Basis von DataForSEO-Daten (Google Ads / Clickstream-Modelle). Keine exakten Zahlen."><Badge tone="zinc">Schätzwert</Badge></Tip>;

// ---------------- Layout-Bausteine ----------------
export function PageHeader({ crumbs = [], title, description, actions, badge }) {
  return (
    <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {crumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="mb-1.5 flex flex-wrap items-center gap-1 text-xs muted">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="size-3" />}
                {c.to ? <Link to={c.to} className="hover:text-zinc-900 dark:hover:text-zinc-100">{c.label}</Link> : <span>{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">{title}{badge}</h1>
        {description && <p className="mt-0.5 max-w-3xl text-[13px] muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
export const Panel = ({ title, actions, children, className, bodyClass, info }) => (
  <section className={cx('card min-w-0', className)}>
    {(title || actions) && (
      <header className="flex min-h-10 items-center justify-between gap-2 border-b border-zinc-100 px-3.5 py-2 dark:border-zinc-800/70">
        <h2 className="flex items-center gap-1.5 text-[13px] font-medium">{title}{info && <InfoTip content={info} />}</h2>
        {actions && <div className="flex items-center gap-1.5">{actions}</div>}
      </header>
    )}
    <div className={cx(bodyClass ?? 'p-3.5')}>{children}</div>
  </section>
);
export function Stat({ label, value, sub, info, tone, children }) {
  return (
    <div className="card px-3.5 py-3">
      <div className="flex items-center gap-1 text-xs muted">{label}{info && <InfoTip content={info} />}</div>
      <div className={cx('mt-1 text-xl font-semibold tabular-nums tracking-tight', tone === 'red' && 'text-red-600 dark:text-red-400', tone === 'green' && 'text-emerald-600 dark:text-emerald-400')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs muted">{sub}</div>}
      {children}
    </div>
  );
}
export const Skeleton = ({ className }) => <div className={cx('skeleton rounded bg-zinc-200/70 dark:bg-zinc-800', className)} />;
export const LoadingRows = ({ rows = 5, label = 'Wird geladen…' }) => (
  <div className="space-y-2 p-3.5" aria-busy="true" aria-label={label}>
    {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-6" />)}
  </div>
);
export function EmptyState({ icon: Icon = Info, title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-3 flex size-9 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900"><Icon className="size-4 text-zinc-500" /></div>
      <div className="text-[13px] font-medium">{title}</div>
      {children && <div className="mt-1 max-w-md text-[13px] muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function ErrorBox({ error, onRetry, className }) {
  if (!error) return null;
  return (
    <div role="alert" className={cx('flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300', className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div className="flex-1">{error.message || String(error)}</div>
      {onRetry && <button className="text-xs font-medium underline" onClick={onRetry}>Erneut versuchen</button>}
    </div>
  );
}
export function Notice({ tone = 'blue', icon: Icon = Info, children, className }) {
  return <div className={cx('flex items-start gap-2 rounded-md px-3 py-2 text-[13px]', TONES[tone], className)}><Icon className="mt-0.5 size-4 shrink-0" /><div className="flex-1">{children}</div></div>;
}

// ---------------- Tabs ----------------
export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800">
      {tabs.map(t => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={cx('-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-2 text-[13px] transition-colors', value === t.id ? 'border-zinc-900 font-medium text-zinc-900 dark:border-zinc-100 dark:text-zinc-100' : 'border-transparent muted hover:text-zinc-900 dark:hover:text-zinc-100')}>
          {t.label}{t.count != null && <span className="rounded bg-zinc-100 px-1 text-[11px] tabular-nums dark:bg-zinc-800">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------- Dialog & Drawer ----------------
export function Dialog({ open, onClose, title, children, footer, wide }) {
  useEffect(() => {
    if (!open) return;
    const h = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-zinc-950/40 p-4 pt-[10vh] backdrop-blur-[1px]" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx('card max-h-[80vh] w-full overflow-auto shadow-xl', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <header className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5 dark:border-zinc-800"><h2 className="text-sm font-medium">{title}</h2><IconButton icon={X} label="Schließen" onClick={onClose} /></header>
        <div className="p-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-zinc-100 px-4 py-2.5 dark:border-zinc-800">{footer}</footer>}
      </div>
    </div>
  );
}
export function Drawer({ open, onClose, title, children, actions }) {
  useEffect(() => {
    if (!open) return;
    const h = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-zinc-950/30" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-label={title} className="flex h-full w-full max-w-2xl flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        <header className="flex items-center justify-between gap-2 border-b border-zinc-100 px-4 py-2.5 dark:border-zinc-800">
          <h2 className="min-w-0 truncate text-sm font-medium">{title}</h2>
          <div className="flex items-center gap-1">{actions}<IconButton icon={X} label="Schließen" onClick={onClose} /></div>
        </header>
        <div className="flex-1 overflow-auto p-4">{children}</div>
      </aside>
    </div>
  );
}

// ---------------- Toasts ----------------
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, tone = 'ok') => {
    const id = Math.random();
    setItems(i => [...i, { id, msg, tone }]);
    setTimeout(() => setItems(i => i.filter(x => x.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[70] flex w-80 flex-col gap-2" aria-live="polite">
        {items.map(t => (
          <div key={t.id} className={cx('card flex items-start gap-2 px-3 py-2.5 text-[13px] shadow-lg', t.tone === 'error' && 'border-red-200 dark:border-red-900')}>
            {t.tone === 'error' ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-500" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />}
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------- DataTable ----------------
/**
 * columns: [{ key, label, render?(row), sort?: (row)=>value | false, className?, info?, align? }]
 * filters: [{ key, label, options:[{value,label}], fn(row, value) }]
 */
export function DataTable({ rows, columns, loading, error, onRetry, empty, filters = [], searchKeys, rowKey = r => r.id, onRowClick, initialSort, pageSize = 50, toolbar, dense = true, selectable, selected, onSelect }) {
  const [sort, setSort] = useState(initialSort || null);
  const [qstr, setQ] = useState('');
  const [fv, setFv] = useState({});
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [qstr, fv, rows]);
  const processed = useMemo(() => {
    let r = rows || [];
    if (qstr && searchKeys) {
      const t = qstr.toLowerCase();
      r = r.filter(x => searchKeys.some(k => String(typeof k === 'function' ? k(x) : x[k] ?? '').toLowerCase().includes(t)));
    }
    for (const f of filters) if (fv[f.key]) r = r.filter(x => f.fn(x, fv[f.key]));
    if (sort) {
      const col = columns.find(c => c.key === sort.key);
      const get = typeof col?.sort === 'function' ? col.sort : x => x[sort.key];
      r = [...r].sort((a, b) => {
        const va = get(a), vb = get(b);
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'de', { numeric: true });
        return sort.dir === 'asc' ? c : -c;
      });
    }
    return r;
  }, [rows, qstr, fv, sort, columns, filters, searchKeys]);
  const pages = Math.max(1, Math.ceil(processed.length / pageSize));
  const view = processed.slice(page * pageSize, (page + 1) * pageSize);
  const toggleSort = c => {
    if (c.sort === false) return;
    setSort(s => (s?.key === c.key ? (s.dir === 'desc' ? { key: c.key, dir: 'asc' } : null) : { key: c.key, dir: 'desc' }));
  };
  const allSelected = selectable && view.length > 0 && view.every(r => selected?.has(rowKey(r)));
  return (
    <div>
      {(searchKeys || filters.length > 0 || toolbar) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800/70">
          {searchKeys && (
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2 top-2 size-3.5 text-zinc-400" />
              <Input value={qstr} onChange={e => setQ(e.target.value)} placeholder="Filtern…" className="h-7 pl-7 text-xs" aria-label="Tabelle filtern" />
            </div>
          )}
          {filters.map(f => (
            <Select key={f.key} value={fv[f.key] || ''} onChange={e => setFv(v => ({ ...v, [f.key]: e.target.value }))} className="h-7 w-auto text-xs" aria-label={f.label}>
              <option value="">{f.label}: alle</option>
              {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          ))}
          <span className="ml-auto text-xs tabular-nums muted">{processed.length} {processed.length === 1 ? 'Eintrag' : 'Einträge'}</span>
          {toolbar}
        </div>
      )}
      {error ? <div className="p-3"><ErrorBox error={error} onRetry={onRetry} /></div>
        : loading && !rows ? <LoadingRows />
          : !processed.length ? (empty || <EmptyState title="Keine Einträge">Keine Daten für die aktuelle Auswahl.</EmptyState>)
            : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-zinc-100 text-left text-xs dark:border-zinc-800/70">
                      {selectable && <th className="w-8 px-3"><input type="checkbox" aria-label="Alle auswählen" checked={allSelected} onChange={() => onSelect(new Set(allSelected ? [] : view.map(rowKey)))} /></th>}
                      {columns.map(c => (
                        <th key={c.key} scope="col" className={cx('whitespace-nowrap px-3 py-2 font-medium muted', c.align === 'right' && 'text-right', c.className)}>
                          <button type="button" onClick={() => toggleSort(c)} className={cx('inline-flex items-center gap-1', c.sort !== false && 'hover:text-zinc-900 dark:hover:text-zinc-100')} disabled={c.sort === false}>
                            {c.label}{c.info && <InfoTip content={c.info} side="bottom" />}
                            {c.sort !== false && (sort?.key === c.key ? (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ChevronsUpDown className="size-3 opacity-30" />)}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {view.map(r => (
                      <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}
                        className={cx('border-b border-zinc-100 last:border-0 dark:border-zinc-800/60', onRowClick && 'cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/40')}>
                        {selectable && <td className="px-3" onClick={e => e.stopPropagation()}><input type="checkbox" aria-label="Auswählen" checked={selected?.has(rowKey(r)) || false} onChange={() => { const s = new Set(selected); s.has(rowKey(r)) ? s.delete(rowKey(r)) : s.add(rowKey(r)); onSelect(s); }} /></td>}
                        {columns.map(c => <td key={c.key} className={cx('px-3 align-top', dense ? 'py-1.5' : 'py-2.5', c.align === 'right' && 'text-right tabular-nums', c.className)}>{c.render ? c.render(r) : r[c.key] ?? '–'}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 border-t border-zinc-100 px-3 py-2 text-xs dark:border-zinc-800/70">
          <span className="muted">Seite {page + 1} von {pages}</span>
          <Button size="sm" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Zurück</Button>
          <Button size="sm" disabled={page >= pages - 1} onClick={() => setPage(p => p + 1)}>Weiter</Button>
        </div>
      )}
    </div>
  );
}

// ---------------- Mini-Charts (SVG, ohne Abhängigkeiten) ----------------
export function Sparkline({ values = [], width = 80, height = 22, invert = false, className }) {
  const v = values.filter(x => x != null);
  if (v.length < 2) return <span className="text-xs muted">–</span>;
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const pts = values.map((x, i) => x == null ? null : [(i / (values.length - 1)) * (width - 2) + 1, invert ? ((x - min) / span) * (height - 4) + 2 : height - 2 - ((x - min) / span) * (height - 4)]).filter(Boolean);
  return <svg width={width} height={height} className={cx('overflow-visible', className)} aria-hidden="true"><polyline fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" points={pts.map(p => p.join(',')).join(' ')} /></svg>;
}

export function LineChart({ series, height = 180, invert = false, yLabel, format = v => v }) {
  // series: [{ name, color, points: [{x: label, y: number|null}] }]
  const ref = useRef(null);
  const [w, setW] = useState(300);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const ro = new ResizeObserver(e => setW(e[0].contentRect.width));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const xs = series[0]?.points.map(p => p.x) || [];
  const all = series.flatMap(s => s.points.map(p => p.y)).filter(v => v != null);
  if (!all.length) return <EmptyState title="Noch keine Verlaufsdaten">Daten erscheinen nach der ersten Messung.</EmptyState>;
  const min = invert ? 1 : Math.min(0, ...all), max = Math.max(...all, invert ? 10 : 1);
  const pad = { l: 36, r: 10, t: 10, b: 22 };
  const iw = Math.max(10, w - pad.l - pad.r), ih = height - pad.t - pad.b;
  const X = i => pad.l + (xs.length <= 1 ? iw / 2 : (i / (xs.length - 1)) * iw);
  const Y = v => invert ? pad.t + ((v - min) / (max - min || 1)) * ih : pad.t + ih - ((v - min) / (max - min || 1)) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => min + t * (max - min));
  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden">
      <svg width={w} height={height} role="img" aria-label={yLabel || 'Verlauf'}>
        {ticks.map((t, i) => <g key={i}><line x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} className="stroke-zinc-100 dark:stroke-zinc-800" /><text x={pad.l - 6} y={Y(t) + 3} textAnchor="end" className="fill-zinc-400 text-[10px]">{format(Math.round(t * 10) / 10)}</text></g>)}
        {xs.map((x, i) => (xs.length <= 8 || i % Math.ceil(xs.length / 8) === 0) && <text key={i} x={X(i)} y={height - 6} textAnchor="middle" className="fill-zinc-400 text-[10px]">{x}</text>)}
        {series.map(s => {
          const segs = s.points.map((p, i) => p.y == null ? null : `${X(i)},${Y(p.y)}`).filter(Boolean);
          return <g key={s.name}><polyline fill="none" stroke={s.color} strokeWidth="1.75" points={segs.join(' ')} />{s.points.map((p, i) => p.y != null && <circle key={i} cx={X(i)} cy={Y(p.y)} r={hover === i ? 3.5 : 2} fill={s.color} />)}</g>;
        })}
        {xs.map((_, i) => <rect key={i} x={X(i) - iw / Math.max(1, xs.length) / 2} y={pad.t} width={iw / Math.max(1, xs.length)} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />)}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute top-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs shadow dark:border-zinc-700 dark:bg-zinc-900" style={{ left: Math.min(X(hover) + 8, w - 160) }}>
          <div className="font-medium">{xs[hover]}</div>
          {series.map(s => <div key={s.name} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.name}: {s.points[hover]?.y == null ? '–' : format(s.points[hover].y)}</div>)}
        </div>
      )}
    </div>
  );
}

export function Meter({ value, max = 100, tone }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const color = tone || (pct >= 70 ? 'bg-emerald-500' : pct >= 40 ? 'bg-amber-500' : 'bg-red-500');
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"><div className={cx('h-full rounded-full', color)} style={{ width: `${pct}%` }} /></div>;
}

export function ScoreBadge({ score, max = 100 }) {
  if (score == null) return <span className="muted">–</span>;
  const p = score / max;
  return <span className={cx('inline-flex min-w-9 justify-center rounded px-1.5 py-px text-xs font-semibold tabular-nums', p >= 0.7 ? TONES.green : p >= 0.4 ? TONES.amber : TONES.red)}>{score}</span>;
}

export const Position = ({ value }) => value == null ? <span className="muted">–</span> : <span className={cx('tabular-nums font-medium', value <= 3 ? 'text-emerald-600 dark:text-emerald-400' : value <= 10 ? 'text-zinc-900 dark:text-zinc-100' : 'muted')}>{value}</span>;

export function Delta({ value, invert = false }) {
  if (value == null || value === 0) return <span className="text-xs muted">±0</span>;
  const good = invert ? value < 0 : value > 0;
  return <span className={cx('text-xs tabular-nums', good ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>{value > 0 ? '+' : ''}{value}</span>;
}

export function ExternalUrl({ url, className }) {
  if (!url) return <span className="muted">–</span>;
  let label = url;
  try { const u = new URL(url); label = u.pathname + u.search || '/'; } catch { /* */ }
  return <a href={url} target="_blank" rel="noreferrer noopener" onClick={e => e.stopPropagation()} className={cx('break-all text-zinc-700 underline decoration-zinc-300 underline-offset-2 hover:decoration-zinc-600 dark:text-zinc-300 dark:decoration-zinc-700', className)} title={url}>{label}</a>;
}

export function Confirm({ open, title, children, onConfirm, onClose, confirmLabel = 'Bestätigen', danger }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Abbrechen</Button><Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}>{confirmLabel}</Button></>}>
      <div className="text-[13px]">{children}</div>
    </Dialog>
  );
}
