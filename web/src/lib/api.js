// Fetch-Wrapper: Cookies (Session), CSRF-Header, verständliche Fehlermeldungen
export class ApiError extends Error {
  constructor(message, status, details) { super(message); this.status = status; this.details = details; }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      signal,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' ? { 'x-ih-csrf': '1' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError('Server nicht erreichbar. Bitte Verbindung prüfen.', 0);
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/login')) onUnauthorized();
    const msg = (data && data.error) || (res.status === 402 ? 'Budget erschöpft oder Funktion nicht freigegeben.' : `Fehler ${res.status}`);
    throw new ApiError(msg, res.status, data?.details);
  }
  return data;
}

export const get = (p, o) => api(p, o);
export const post = (p, body = {}) => api(p, { method: 'POST', body });
export const patch = (p, body = {}) => api(p, { method: 'PATCH', body });
export const put = (p, body = {}) => api(p, { method: 'PUT', body });
export const del = p => api(p, { method: 'DELETE' });
