#!/usr/bin/env node
// Fetches every source, cleans the events and writes a static site to dist/.
// Usage: node scripts/build.mjs          (live data)
//        node scripts/build.mjs --demo   (offline, uses fixtures/ so you can try the design)
import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENT_ADAPTERS, news as newsAdapter, campusFilter } from './lib/sources.mjs';
import { finalize, dedupe, mergeRuns, BOROUGHS, CATEGORIES } from './lib/normalize.mjs';
import { fetchText as liveFetchText, nowNy, addDays } from './lib/util.mjs';
import { renderSite } from './lib/render.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const DEMO = process.argv.includes('--demo');
const log = (...a) => console.log(...a);

const site = JSON.parse(await readFile(join(ROOT, 'config/site.json'), 'utf8'));
const { sources } = JSON.parse(await readFile(join(ROOT, 'config/sources.json'), 'utf8'));

// In demo mode every request is answered from fixtures/ (built by fixtures/make-fixtures.mjs).
let fetchText = liveFetchText;
if (DEMO) {
  const { fixtureFor } = await import('../fixtures/make-fixtures.mjs');
  fetchText = async url => { const body = fixtureFor(url); if (body == null) throw new Error('no fixture'); return body; };
  process.env.TICKETMASTER_KEY ||= 'demo';
}
const ctx = {
  daysAhead: site.daysAhead || 30,
  log,
  fetchText: (u, o) => fetchText(u, o),
  fetchJson: async (u, o) => JSON.parse(await fetchText(u, { ...o, headers: { accept: 'application/json', ...(o?.headers || {}) } })),
};

// Never let an API key end up in a log or in data/status.json.
const SECRETS = ['TICKETMASTER_KEY', 'SEATGEEK_CLIENT_ID', 'SOCRATA_APP_TOKEN'].map(k => process.env[k]).filter(v => v && v.length > 4 && v !== 'demo');
const redact = t => SECRETS.reduce((acc, v) => acc.split(v).join('***'), String(t));

const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms).unref())]);

log(`Building ${site.name}${DEMO ? ' (demo data)' : ''}…`);
const t0 = Date.now();
const report = [];
const active = sources.filter(s => s.enabled !== false);

// Run sources a few at a time: hundreds of feeds at once overload small sites and the runner's network.
async function pool(items, size, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}
const eventResults = await pool(active.filter(s => s.type !== 'news'), 24, async src => {
  const adapter = EVENT_ADAPTERS[src.type];
  if (!adapter) { report.push({ id: src.id, name: src.name, ok: false, count: 0, error: `unknown type ${src.type}` }); return []; }
  try {
    const raw = await withTimeout(adapter(src, ctx), 180000, src.id);
    const events = raw.map(r => r && (src.campus ? campusFilter(r) : r)).map(r => r && finalize(r, src)).filter(Boolean);
    // Photos belong to the organizers. Only show them from sources whose terms allow it ("images": true).
    if (src.images !== true) for (const e of events) e.image = '';
    report.push({ id: src.id, name: src.name, ok: true, count: events.length });
    log(`  ✓ ${src.id}: ${events.length} events (${raw.length} raw)`);
    return events;
  } catch (e) {
    report.push({ id: src.id, name: src.name, ok: false, count: 0, error: redact(e.message || e).slice(0, 200) });
    log(`  ✗ ${src.id}: ${redact(e.message)}`);
    return [];
  }
});

const newsResults = await Promise.all(active.filter(s => s.type === 'news').map(async src => {
  try { return await withTimeout(newsAdapter(src, ctx), 30000, src.id); } catch (e) { log(`  ✗ ${src.id}: ${redact(e.message)}`); return []; }
}));
const news = newsResults.flat().sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 10);

// Keep events that haven't ended and start within the window.
const now = nowNy();
const today = now.slice(0, 10);
const until = addDays(today, ctx.daysAhead);
let events = dedupe(mergeRuns(eventResults.flat())).filter(e => {
  if (e.start.slice(0, 10) >= until) return false;
  const end = e.end && e.end > e.start ? e.end : null;
  if (end) return end.slice(0, 10) >= today;
  return e.start.slice(0, 10) >= today;
});
events.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));

if (!events.length && !DEMO) {
  // Never publish an empty site: keep the last good data if this run got nothing.
  log('No events fetched. Keeping the previous build.');
  process.exit(existsSync(join(DIST, 'index.html')) ? 0 : 1);
}

await rm(DIST, { recursive: true, force: true });
await mkdir(join(DIST, 'data'), { recursive: true });
const stats = await renderSite({ root: ROOT, dist: DIST, site, events, news, report, demo: DEMO, BOROUGHS, CATEGORIES });
if (existsSync(join(ROOT, 'static'))) await cp(join(ROOT, 'static'), DIST, { recursive: true });

log(`\n${events.length} events · ${report.filter(r => r.ok).length}/${report.length} sources ok · ${stats.pages} pages · ${(Date.now() - t0) / 1000}s`);
log(`Area counts: ${BOROUGHS.map(b => `${b} ${events.filter(e => e.borough === b).length}`).join(', ')}`);
