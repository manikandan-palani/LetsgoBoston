// Small helpers shared by the fetchers. No dependencies.

export const TZ = 'America/New_York';

const nyParts = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** Any Date -> "YYYY-MM-DDTHH:MM" in Boston (US Eastern) local time. */
export function toNyLocal(date) {
  if (!(date instanceof Date) || isNaN(date)) return null;
  const p = Object.fromEntries(nyParts.formatToParts(date).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/**
 * Normalise a time string to NY local "YYYY-MM-DDTHH:MM".
 * Strings with a zone (Z or +hh:mm) are converted; strings without are assumed already NY local.
 */
export function normTime(s) {
  if (!s) return null;
  s = String(s).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00`;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) {
    const d = new Date(s);
    return isNaN(d) ? null : toNyLocal(d);
  }
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(s)) return toNyLocal(new Date(s.replace(' ', 'T')));
  return `${m[1]}T${m[2]}:${m[3]}`;
}

export function nowNy() { return toNyLocal(new Date()); }

export function addDays(localDay, n) {
  const d = new Date(localDay.slice(0, 10) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', eacute: 'é', reg: '®', trade: '™', copy: '©' };

export function decodeEntities(s = '') {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** Strip HTML, decode entities, collapse whitespace. */
export function cleanText(s = '', max = 0) {
  s = String(s).replace(/\bADDRESS:\s*/g, ' ');
  let t = decodeEntities(String(s)
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, ' ')
    .replace(/<[^>]+>/g, ' '));
  t = decodeEntities(t).replace(/\s+/g, ' ').trim();
  if (max && t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return t;
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

export function safeUrl(u) {
  if (!u) return '';
  try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; }
}

const UA = 'Mozilla/5.0 (compatible; LetsGoBoston/1.0; +https://github.com/)';

export async function fetchText(url, { timeout = 25000, headers = {}, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout); timer.unref?.();
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*', ...headers }, signal: ctl.signal, redirect: 'follow' });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.fatal = true; throw e; }
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (e.fatal) break;
      await new Promise(r => setTimeout(r, 800 * (attempt + 1) ** 2));
    } finally { clearTimeout(timer); }
  }
  throw lastErr;
}

export async function fetchJson(url, opts) {
  return JSON.parse(await fetchText(url, { ...opts, headers: { accept: 'application/json', ...(opts?.headers || {}) } }));
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
