import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useLocalStorage } from '../lib/hooks.js';

const Ctx = createContext(null);
export const useWorkspace = () => useContext(Ctx);

export function WorkspaceProvider({ children, user }) {
  const [clients, setClients] = useState(null);
  const [error, setError] = useState(null);
  const [siteId, setSiteId] = useLocalStorage('ih-site', null);
  const [theme, setTheme] = useLocalStorage('ih-theme', 'system');

  const reload = useCallback(async () => {
    try { setClients(await api('/api/clients')); setError(null); } catch (e) { setError(e); }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches));
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const sites = useMemo(() => (clients || []).flatMap(c => c.sites.map(s => ({ ...s, client_name: c.name }))), [clients]);
  const site = sites.find(s => s.id === siteId) || null;
  // Gewählte Website existiert nicht mehr -> erste verfügbare wählen
  useEffect(() => { if (clients && !site && sites.length) setSiteId(sites[0].id); }, [clients, site, sites, setSiteId]);
  const client = site ? (clients || []).find(c => c.id === site.client_id) : null;

  return <Ctx.Provider value={{ user, clients, sites, site, client, siteId: site?.id || null, setSiteId, reload, error, theme, setTheme }}>{children}</Ctx.Provider>;
}
