import { z } from 'zod';
import { q, one } from '../lib/db.js';
import { config } from '../lib/config.js';
import { hashPassword, verifyPassword, sha256, randomToken, passwordPolicy } from '../lib/security.js';
import { logWarn, logInfo } from '../lib/log.js';

export const COOKIE = 'ih_session';
const failures = new Map(); // email -> {count, until}

export async function ensureAdmin() {
  const n = await one('SELECT COUNT(*)::int n FROM users');
  if (n.n > 0) return;
  if (!config.adminEmail || !config.adminInitialPassword) {
    console.warn('[auth] Kein Benutzer vorhanden – ADMIN_EMAIL und ADMIN_INITIAL_PASSWORD setzen, um den Administrator anzulegen.');
    return;
  }
  const err = passwordPolicy(config.adminInitialPassword);
  if (err) throw new Error('ADMIN_INITIAL_PASSWORD: ' + err);
  await q('INSERT INTO users(email, password_hash) VALUES ($1,$2)', [config.adminEmail.toLowerCase(), await hashPassword(config.adminInitialPassword)]);
  await logInfo(`Administrator ${config.adminEmail} angelegt`);
}

export async function sessionUser(req) {
  const tok = req.cookies?.[COOKIE];
  if (!tok) return null;
  const unsigned = req.unsignCookie(tok);
  if (!unsigned.valid) return null;
  const s = await one(`SELECT s.id, s.user_id, s.expires_at, u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at > now()`, [sha256(unsigned.value)]);
  if (!s) return null;
  // Gleitende Verlängerung (max. alle 5 Minuten schreiben)
  await q(`UPDATE sessions SET last_seen=now(), expires_at=now() + ($2 || ' hours')::interval WHERE id=$1 AND last_seen < now() - interval '5 minutes'`, [s.id, String(config.sessionHours)]);
  return { id: s.user_id, email: s.email, sessionId: s.id };
}

const cookieOpts = () => ({ path: '/', httpOnly: true, secure: config.isProd, sameSite: 'strict', signed: true, maxAge: config.sessionHours * 3600 });

export default async function authRoutes(app) {
  app.post('/api/auth/login', { config: { rateLimit: { max: 8, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }).parse(req.body);
    const email = body.email.toLowerCase();
    const f = failures.get(email);
    if (f && f.until > Date.now()) return reply.code(429).send({ error: 'Zu viele Fehlversuche. Bitte in einigen Minuten erneut versuchen.' });
    const user = await one('SELECT * FROM users WHERE email=$1', [email]);
    const ok = user ? await verifyPassword(body.password, user.password_hash) : (await verifyPassword(body.password, 'scrypt$16384$8$1$AAAA$AAAA'), false);
    if (!ok) {
      const cur = failures.get(email) || { count: 0, until: 0 };
      cur.count++;
      if (cur.count >= 5) { cur.until = Date.now() + 15 * 60_000; cur.count = 0; }
      failures.set(email, cur);
      await logWarn('Fehlgeschlagener Login', { email, ip: req.ip });
      return reply.code(401).send({ error: 'E-Mail oder Passwort ist falsch.' });
    }
    failures.delete(email);
    const token = randomToken(32);
    await q(`INSERT INTO sessions(id, user_id, expires_at, ip, user_agent) VALUES ($1,$2, now() + ($3 || ' hours')::interval, $4, $5)`,
      [sha256(token), user.id, String(config.sessionHours), req.ip, String(req.headers['user-agent'] || '').slice(0, 300)]);
    await q('UPDATE users SET last_login_at=now() WHERE id=$1', [user.id]);
    reply.setCookie(COOKIE, token, cookieOpts());
    return { ok: true, user: { email: user.email } };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const u = await sessionUser(req);
    if (u) await q('DELETE FROM sessions WHERE id=$1', [u.sessionId]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req, reply) => {
    const u = await sessionUser(req);
    if (!u) return reply.code(401).send({ error: 'Nicht angemeldet' });
    return { user: { email: u.email } };
  });

  app.post('/api/auth/password', async (req, reply) => {
    const u = await sessionUser(req);
    if (!u) return reply.code(401).send({ error: 'Nicht angemeldet' });
    const b = z.object({ current: z.string(), next: z.string() }).parse(req.body);
    const user = await one('SELECT * FROM users WHERE id=$1', [u.id]);
    if (!(await verifyPassword(b.current, user.password_hash))) return reply.code(400).send({ error: 'Aktuelles Passwort ist falsch' });
    const err = passwordPolicy(b.next);
    if (err) return reply.code(400).send({ error: err });
    await q('UPDATE users SET password_hash=$2 WHERE id=$1', [u.id, await hashPassword(b.next)]);
    await q('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [u.id, u.sessionId]); // andere Sitzungen abmelden
    return { ok: true };
  });

  app.get('/api/auth/sessions', async (req, reply) => {
    const u = await sessionUser(req);
    if (!u) return reply.code(401).send({ error: 'Nicht angemeldet' });
    const rows = (await q('SELECT id, created_at, last_seen, expires_at, ip, user_agent FROM sessions WHERE user_id=$1 ORDER BY last_seen DESC', [u.id])).rows;
    return rows.map(r => ({ ...r, current: r.id === u.sessionId, id: r.id.slice(0, 12) }));
  });

  app.post('/api/auth/sessions/revoke-others', async (req, reply) => {
    const u = await sessionUser(req);
    if (!u) return reply.code(401).send({ error: 'Nicht angemeldet' });
    const r = await q('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [u.id, u.sessionId]);
    return { revoked: r.rowCount };
  });
}
