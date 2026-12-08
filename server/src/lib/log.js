import { q } from './db.js';

// Fehlerprotokollierung: stdout (Coolify-Logs) + Tabelle app_log (in der UI einsehbar)
function redact(ctx) {
  if (!ctx) return null;
  const s = JSON.stringify(ctx, (k, v) => (/pass|secret|token|key|authorization/i.test(k) ? '[redacted]' : v));
  return s.length > 8000 ? { truncated: s.slice(0, 8000) } : JSON.parse(s);
}

export async function logEvent(level, message, context) {
  const line = `[${level}] ${message}`;
  (level === 'error' ? console.error : console.log)(line, context ? JSON.stringify(redact(context)) : '');
  try {
    await q('INSERT INTO app_log(level, message, context) VALUES ($1,$2,$3)', [level, String(message).slice(0, 2000), redact(context)]);
  } catch { /* Logging darf nie selbst crashen */ }
}

export const logError = (msg, ctx) => logEvent('error', msg, ctx);
export const logInfo = (msg, ctx) => logEvent('info', msg, ctx);
export const logWarn = (msg, ctx) => logEvent('warn', msg, ctx);
