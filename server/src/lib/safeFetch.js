// SSRF-geschützter HTTP-Client für Crawler & Audits.
// - nur http/https, Ports 80/443, keine Zugangsdaten in URLs
// - DNS-Auflösung wird in der Verbindung selbst geprüft (verhindert DNS-Rebinding):
//   der undici-Agent verbindet sich nur mit der zuvor geprüften öffentlichen IP
// - Weiterleitungen werden manuell verfolgt und jede Station erneut geprüft
// - Größen- und Zeitlimits
import dns from 'node:dns';
import net from 'node:net';
import { Agent, fetch as ufetch } from 'undici';
import { config } from './config.js';

const blocked = new net.BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
].forEach(([a, p]) => blocked.addSubnet(a, p, 'ipv4'));
[
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001::', 23], ['2001:db8::', 32],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2002::', 16]
].forEach(([a, p]) => blocked.addSubnet(a, p, 'ipv6'));

export function isPublicIp(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isPublicIp(mapped[1]);
  const fam = net.isIP(ip);
  if (!fam) return false;
  return !blocked.check(ip, fam === 4 ? 'ipv4' : 'ipv6');
}

export class FetchBlockedError extends Error {}

function allowedTestHost(host) {
  return config.crawlerTestAllowHosts.includes(host);
}

export function assertSafeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new FetchBlockedError('Ungültige URL'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new FetchBlockedError('Nur http/https erlaubt');
  if (u.username || u.password) throw new FetchBlockedError('Zugangsdaten in URLs sind nicht erlaubt');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (allowedTestHost(u.host) || allowedTestHost(host)) return u;
  if (u.port && !['80', '443'].includes(u.port)) throw new FetchBlockedError('Nur Standard-Ports 80/443 erlaubt');
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw new FetchBlockedError('Interne Adressen sind gesperrt');
  } else if (!host.includes('.') || /\.(local|internal|localhost|lan|home|corp)$/i.test(host) || host === 'localhost') {
    throw new FetchBlockedError('Interne Hostnamen sind gesperrt');
  }
  return u;
}

function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    const ok = (addrs || []).filter(a => isPublicIp(a.address) || allowedTestHost(hostname));
    if (!ok.length || ok.length !== addrs.length) {
      return cb(new FetchBlockedError(`Ziel ${hostname} löst auf interne Adresse auf – gesperrt`));
    }
    if (options.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

const agent = new Agent({
  connect: { lookup: safeLookup, timeout: 10000 },
  headersTimeout: 15000,
  bodyTimeout: 20000,
  connections: 16
});

/**
 * Holt eine URL sicher. Gibt { url, finalUrl, status, headers, body, redirectChain, ms, size, contentType } zurück.
 */
export async function safeFetch(raw, { method = 'GET', maxBytes = 3_000_000, maxRedirects = 5, timeoutMs = 20000, accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', readBody = true } = {}) {
  let url = assertSafeUrl(raw).toString();
  const chain = [];
  const started = Date.now();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await ufetch(url, {
      method,
      redirect: 'manual',
      dispatcher: agent,
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': config.userAgent, accept, 'accept-language': 'de-DE,de;q=0.9,en;q=0.6' }
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const next = new URL(res.headers.get('location'), url).toString();
      chain.push({ url, status: res.status, location: next });
      await res.body?.cancel().catch(() => {});
      assertSafeUrl(next);
      url = next;
      continue;
    }
    let body = '';
    let size = 0;
    if (readBody && method !== 'HEAD' && res.body) {
      const reader = res.body.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) { await reader.cancel().catch(() => {}); break; }
        chunks.push(value);
      }
      body = Buffer.concat(chunks).toString('utf8');
    } else {
      await res.body?.cancel().catch(() => {});
    }
    return {
      url: raw, finalUrl: url, status: res.status, headers: res.headers, body, size,
      contentType: res.headers.get('content-type') || '', redirectChain: chain, ms: Date.now() - started,
      truncated: size > maxBytes
    };
  }
  return { url: raw, finalUrl: url, status: 0, headers: new Headers(), body: '', size: 0, contentType: '', redirectChain: chain, ms: Date.now() - started, error: 'Zu viele Weiterleitungen' };
}
