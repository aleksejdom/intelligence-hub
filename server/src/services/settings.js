import { q, one, many } from '../lib/db.js';
import { encrypt, decrypt } from '../lib/security.js';
import { config } from '../lib/config.js';

export const DEFAULTS = {
  seo_budget_usd: config.monthlyBudgetUsd,
  geo_budget_usd: 0,
  geo_paid_enabled: false,             // GEO-Monitoring kostet Geld -> erst nach Freigabe
  dfs_mode: 'live',                    // live | sandbox | test
  rank_default_depth: 20,
  rank_weekday: 1,                     // Montag
  rank_hour_utc: 5,
  default_language_code: 'de',
  default_location_code: 2276,
  default_location_name: 'Germany',
  default_device: 'desktop',
  cache_days_volume: 30,
  cache_days_labs: 7
};

export async function getSetting(key) {
  const row = await one('SELECT value, encrypted FROM settings WHERE key=$1', [key]);
  if (!row) return DEFAULTS[key];
  if (row.encrypted) return decrypt(row.value.v);
  return row.value.v;
}

export async function setSetting(key, value, { secret = false } = {}) {
  const stored = { v: secret ? encrypt(value) : value };
  await q(`INSERT INTO settings(key, value, encrypted, updated_at) VALUES ($1,$2,$3,now())
           ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, encrypted=EXCLUDED.encrypted, updated_at=now()`, [key, stored, secret]);
}

export async function deleteSetting(key) {
  await q('DELETE FROM settings WHERE key=$1', [key]);
}

export async function allPublicSettings() {
  const rows = await many('SELECT key, value, encrypted FROM settings');
  const out = { ...DEFAULTS };
  for (const r of rows) if (!r.encrypted) out[r.key] = r.value.v;
  return out;
}

// DataForSEO-Zugangsdaten: Coolify-Umgebungsvariablen haben Vorrang, sonst verschlüsselt in der DB
export async function getDfsCredentials() {
  if (config.dfsLogin && config.dfsPassword) return { login: config.dfsLogin, password: config.dfsPassword, source: 'env' };
  const login = await getSetting('dfs_login');
  const password = await getSetting('dfs_password');
  if (login && password) return { login, password, source: 'settings' };
  return null;
}
