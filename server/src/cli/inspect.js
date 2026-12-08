// Diagnose im Container: node server/src/cli/inspect.js – zeigt die letzten Crawls und Seiten
import { many, pool } from '../lib/db.js';
const crawls = await many(`SELECT c.id, s.url, c.status, c.pages_crawled, c.pages_found, c.error, c.stats->'robotsStatus' AS robots, c.finished_at FROM crawls c JOIN sites s ON s.id=c.site_id ORDER BY c.created_at DESC LIMIT 5`);
console.log(JSON.stringify(crawls, null, 1));
const pages = await many(`SELECT url, final_url, status_code, error, content_type, word_count, links_internal, redirect_chain, size_bytes FROM pages ORDER BY created_at DESC LIMIT 10`);
console.log(JSON.stringify(pages, null, 1));
await pool.end();
