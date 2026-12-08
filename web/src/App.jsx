import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { api, setUnauthorizedHandler } from './lib/api.js';
import { ToastProvider } from './components/ui.jsx';
import { WorkspaceProvider } from './components/Workspace.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Overview from './pages/Overview.jsx';
import Clients from './pages/Clients.jsx';
import Tasks from './pages/Tasks.jsx';
import SeoDashboard from './pages/seo/Dashboard.jsx';
import SeoAudit from './pages/seo/Audit.jsx';
import Pages from './pages/seo/Pages.jsx';
import Keywords from './pages/seo/Keywords.jsx';
import Rankings from './pages/seo/Rankings.jsx';
import Competitors from './pages/seo/Competitors.jsx';
import Gaps from './pages/seo/Gaps.jsx';
import GeoDashboard from './pages/geo/Dashboard.jsx';
import GeoAudit from './pages/geo/Audit.jsx';
import GeoVisibility from './pages/geo/Visibility.jsx';
import Prompts from './pages/geo/Prompts.jsx';
import GeoCompetitors from './pages/geo/Competitors.jsx';
import Mentions from './pages/geo/Mentions.jsx';
import Citations from './pages/geo/Citations.jsx';
import ContentGaps from './pages/geo/ContentGaps.jsx';
import Reports from './pages/admin/Reports.jsx';
import WordPress from './pages/admin/WordPress.jsx';
import Costs from './pages/admin/Costs.jsx';
import SettingsPage from './pages/admin/Settings.jsx';
import NotFound from './pages/NotFound.jsx';

export default function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    api('/api/auth/me').then(r => setUser(r.user)).catch(() => setUser(null));
  }, []);
  if (user === undefined) return <div className="flex min-h-screen items-center justify-center text-sm muted" aria-busy="true">Wird geladen…</div>;
  return (
    <ToastProvider>
      {!user ? <Login onLogin={setUser} /> : (
        <WorkspaceProvider user={user}>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Overview />} />
                <Route path="clients" element={<Clients />} />
                <Route path="tasks" element={<Tasks />} />
                <Route path="seo" element={<SeoDashboard />} />
                <Route path="seo/audit" element={<SeoAudit />} />
                <Route path="seo/pages" element={<Pages />} />
                <Route path="seo/keywords" element={<Keywords />} />
                <Route path="seo/rankings" element={<Rankings />} />
                <Route path="seo/competitors" element={<Competitors />} />
                <Route path="seo/gaps" element={<Gaps />} />
                <Route path="seo/opportunities" element={<Tasks module="seo" />} />
                <Route path="geo" element={<GeoDashboard />} />
                <Route path="geo/audit" element={<GeoAudit />} />
                <Route path="geo/visibility" element={<GeoVisibility />} />
                <Route path="geo/prompts" element={<Prompts />} />
                <Route path="geo/competitors" element={<GeoCompetitors />} />
                <Route path="geo/mentions" element={<Mentions />} />
                <Route path="geo/citations" element={<Citations />} />
                <Route path="geo/gaps" element={<ContentGaps />} />
                <Route path="reports" element={<Reports />} />
                <Route path="wordpress" element={<WordPress />} />
                <Route path="costs" element={<Costs />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </WorkspaceProvider>
      )}
    </ToastProvider>
  );
}
