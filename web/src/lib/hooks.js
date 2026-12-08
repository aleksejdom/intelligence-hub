import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Lädt Daten von einer API-Route. path=null -> nichts laden. Optional Polling. */
export function useApi(path, { poll = 0, deps = [] } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: !!path });
  const ctrl = useRef(null);
  const load = useCallback(async (silent = false) => {
    if (!path) { setState({ data: null, error: null, loading: false }); return; }
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    if (!silent) setState(s => ({ ...s, loading: true, error: null }));
    try {
      const data = await api(path, { signal: c.signal });
      setState({ data, error: null, loading: false });
    } catch (e) {
      if (e.name !== 'AbortError') setState(s => ({ ...s, error: e, loading: false }));
    }
  }, [path, ...deps]); // eslint-disable-line
  useEffect(() => { load(); return () => ctrl.current?.abort(); }, [load]);
  useEffect(() => {
    if (!poll || !path) return;
    const t = setInterval(() => load(true), poll);
    return () => clearInterval(t);
  }, [poll, path, load]);
  return { ...state, reload: load, setData: d => setState(s => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

export function useLocalStorage(key, initial) {
  const [v, setV] = useState(() => { try { const s = localStorage.getItem(key); return s !== null ? JSON.parse(s) : initial; } catch { return initial; } });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* */ } }, [key, v]);
  return [v, setV];
}

/** Führt eine Aktion aus und liefert busy/error-Status */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, { onError } = {}) => {
    setBusy(true);
    try { return await fn(); } catch (e) { onError?.(e); throw e; } finally { setBusy(false); }
  }, []);
  return [busy, run];
}
