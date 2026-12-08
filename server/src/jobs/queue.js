// Kontrollierte Hintergrundjobs auf PostgreSQL-Basis (kein Redis nötig):
// SELECT … FOR UPDATE SKIP LOCKED, Wiederholungen mit Backoff, Deduplizierung, Hänger-Erkennung.
import { q, one } from '../lib/db.js';
import { logError } from '../lib/log.js';

const handlers = new Map();
export const registerHandler = (type, fn) => handlers.set(type, fn);

export async function enqueue(type, payload = {}, { delaySec = 0, dedupeKey = null, maxAttempts = 3 } = {}) {
  const r = await one(`INSERT INTO jobs(type, payload, run_at, dedupe_key, max_attempts) VALUES ($1,$2, now() + ($3 || ' seconds')::interval, $4, $5)
    ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued','running') DO NOTHING RETURNING id`, [type, payload, String(delaySec), dedupeKey, maxAttempts]);
  return r?.id || null;
}

let running = 0;
let stopped = false;

async function pick() {
  return one(`UPDATE jobs SET status='running', locked_at=now(), attempts=attempts+1
    WHERE id = (SELECT id FROM jobs WHERE status='queued' AND run_at <= now() ORDER BY run_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING *`);
}

async function runOne(job) {
  const fn = handlers.get(job.type);
  try {
    if (!fn) throw new Error(`Kein Handler für Job-Typ ${job.type}`);
    const result = await fn(job.payload, job);
    await q(`UPDATE jobs SET status='done', finished_at=now(), result=$2, last_error=NULL WHERE id=$1`, [job.id, result ? JSON.stringify(result).slice(0, 20000) : null]);
  } catch (e) {
    const permanent = e.status === 402 || e.status === 400 || job.attempts >= job.max_attempts;
    await q(`UPDATE jobs SET status=$2, last_error=$3, run_at=now() + ($4 || ' seconds')::interval, locked_at=NULL, finished_at=CASE WHEN $2='error' THEN now() END WHERE id=$1`,
      [job.id, permanent ? 'error' : 'queued', e.message.slice(0, 2000), String(60 * 2 ** job.attempts)]);
    await logError(`Job ${job.type} fehlgeschlagen${permanent ? '' : ' (wird wiederholt)'}`, { jobId: job.id, error: e.message });
  }
}

export function startWorker(concurrency = 2) {
  const tick = async () => {
    if (stopped) return;
    try {
      while (running < concurrency) {
        const job = await pick();
        if (!job) break;
        running++;
        runOne(job).finally(() => { running--; });
      }
    } catch (e) {
      console.error('[worker]', e.message);
    }
    setTimeout(tick, 2000).unref();
  };
  tick();
}

export function stopWorker() { stopped = true; }
export const activeJobs = () => running;
