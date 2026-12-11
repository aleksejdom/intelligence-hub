import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { config } from './lib/config.js';
import { pool, migrate, one } from './lib/db.js';
import { logError } from './lib/log.js';
import authRoutes, { ensureAdmin } from './routes/auth.js';
import apiRoutes from './routes/api.js';
import connectorRoutes from './routes/connector.js';
import mcpRoutes from './routes/mcp.js';
import { startWorker, stopWorker, activeJobs } from './jobs/queue.js';
import { startScheduler } from './jobs/handlers.js';
import { FetchBlockedError } from './lib/safeFetch.js';

const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');

export async function buildApp() {
  const app = Fastify({
    logger: { level: config.isProd ? 'warn' : 'info' },
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"], fontSrc: ["'self'", 'data:'], frameAncestors: ["'none'"], formAction: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"]
      }
    },
    crossOriginEmbedderPolicy: false,
    hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: false } : false
  });
  // Leere JSON-Bodies tolerieren (z. B. POST ohne Parameter)
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body)); } catch { done(Object.assign(new Error('Ungültiges JSON'), { statusCode: 400 })); }
  });
  await app.register(cookie, { secret: config.appSecret });
  await app.register(rateLimit, { global: true, max: 600, timeWindow: '1 minute', allowList: req => req.url === '/health' });

  app.setErrorHandler(async (err, req, reply) => {
    if (err instanceof ZodError) {
      const msg = err.issues.map(i => `${i.path.join('.') || 'Eingabe'}: ${i.message}`).join('; ');
      return reply.code(400).send({ error: `Ungültige Eingabe – ${msg}` });
    }
    if (err instanceof FetchBlockedError) return reply.code(400).send({ error: err.message });
    if (err.statusCode === 429) return reply.code(429).send({ error: 'Zu viele Anfragen – bitte kurz warten.' });
    const status = err.status || err.statusCode || 500;
    if (status >= 500) await logError(`API-Fehler ${req.method} ${req.url.split('?')[0]}`, { error: err.message, stack: err.stack?.split('\n').slice(0, 5).join(' | ') });
    return reply.code(status).send({ error: status >= 500 ? 'Interner Fehler – Details im Fehlerprotokoll (Einstellungen → System).' : err.message, details: err.details });
  });

  app.get('/health', async (req, reply) => {
    try {
      await one('SELECT 1');
      return { ok: true, db: 'ok', jobs: activeJobs(), version: process.env.APP_VERSION || 'dev' };
    } catch (e) {
      return reply.code(503).send({ ok: false, db: 'error' });
    }
  });

  await app.register(authRoutes);
  await app.register(connectorRoutes);
  await app.register(apiRoutes);
  await app.register(mcpRoutes);

  if (fs.existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: '/', wildcard: true, maxAge: '1h' });
    app.addHook('onSend', async (req, reply, payload) => { if (req.url.startsWith('/assets/') && reply.statusCode === 200) reply.header('cache-control', 'public, max-age=31536000, immutable'); return payload; });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/assets/') || req.url.startsWith('/downloads/')) return reply.code(404).send({ error: 'Nicht gefunden' });
      return reply.type('text/html').header('cache-control', 'no-cache').sendFile('index.html');
    });
  }
  return app;
}

async function main() {
  await migrate();
  await ensureAdmin();
  const app = await buildApp();
  // Dual-Stack (IPv4 + IPv6), Fallback auf IPv4, falls IPv6 im Container deaktiviert ist
  try { await app.listen({ port: config.port, host: '::' }); } catch (e) {
    if (e.code !== 'EAFNOSUPPORT' && e.code !== 'EADDRNOTAVAIL') throw e;
    await app.listen({ port: config.port, host: '0.0.0.0' });
  }
  console.log(`Intelligence Hub läuft auf Port ${config.port}`);
  startWorker(config.workerConcurrency);
  if (config.enableScheduler) startScheduler();

  const shutdown = async sig => {
    console.log(`${sig} empfangen – fahre herunter`);
    stopWorker();
    await app.close().catch(() => {});
    const until = Date.now() + 20000;
    while (activeJobs() > 0 && Date.now() < until) await new Promise(r => setTimeout(r, 500));
    await pool.end().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  process.on('unhandledRejection', e => logError('Unbehandelte Promise-Ablehnung', { error: String(e?.message || e) }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
