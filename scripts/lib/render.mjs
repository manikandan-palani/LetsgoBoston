// Writes dist/: pre-rendered HTML pages (home + one per borough / category / filter),
// compact JSON data, service worker, manifest, sitemap.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import * as core from '../../src/core.js';
import { nowNy, addDays } from './util.mjs';

const slug = s => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function compact(e, srcIndex) {
  const o = { i: e.id, t: e.title, s: e.start, b: core.BORO.indexOf(e.borough), c: e.cats, o: srcIndex };
  if (e.end && e.end > e.start) o.e = e.end;
  if (e.allDay) o.a = 1;
  if (e.venue) o.v = e.venue;
  if (e.address && e.address !== e.venue) o.d = e.address;
  if (e.free) o.f = 1;
  if (e.kids) o.k = 1;
  if (e.price && !e.free) o.p = e.price;
  if (e.url) o.u = e.url;
  if (e.image) o.g = e.image;
  if (e.lat) { o.y = e.lat; o.x = e.lon; }
  if (e.desc) o.n = e.desc;
  return o;
}

function minifyCss(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').replace(/;}/g, '}').trim();
}
function stripJs(js) {
  // light-touch: drop full-line comments and leading indentation (safe for our own code)
  return js.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//')).join('\n');
}

const sha = t => `'sha256-${createHash('sha256').update(t, 'utf8').digest('base64')}'`;

/**
 * Content-Security-Policy for one page: only this page's own inline scripts and styles
 * (by hash) may run, nothing may be framed or posted, images may come from https sites.
 * AdSense needs a looser policy, so it is only widened when an ad slot uses AdSense.
 */
function cspFor(html, adsense) {
  const scripts = [...html.matchAll(/<script(?![^>]*\btype=["']application\/(?:ld\+)?json["'])[^>]*>([\s\S]*?)<\/script>/g)].map(m => sha(m[1]));
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => sha(m[1]));
  const g = adsense ? ' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com https://*.gstatic.com https://*.adtrafficquality.google' : '';
  return [
    "default-src 'self'",
    `script-src 'self' ${scripts.join(' ')}${g}`,
    adsense ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' ${styles.join(' ')}`,
    "img-src 'self' https: data:",
    `connect-src 'self'${adsense ? ' https:' : ''}`,
    `frame-src ${adsense ? 'https:' : "'none'"}`,
    "font-src 'self'", "manifest-src 'self'", "worker-src 'self'", "media-src 'none'",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", 'upgrade-insecure-requests',
  ].join('; ');
}

function nyOffset(local) {
  const d = new Date(local + ':00Z');
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(d).find(p => p.type === 'timeZoneName')?.value || 'GMT-5';
  const h = +name.replace('GMT', '') || -5;
  return `${h < 0 ? '-' : '+'}${String(Math.abs(h)).padStart(2, '0')}:00`;
}

export async function renderSite({ root, dist, site, events, news, report, demo, CATEGORIES }) {
  const now = nowNy();
  const today = now.slice(0, 10);
  const generated = new Date().toISOString();
  const srcNames = report.map(r => r.name);
  const ev = events.map(e => compact(e, srcNames.indexOf(e.source)));

  const cats = Object.fromEntries(CATEGORIES.map(([id, label, emoji]) => [id, [label, emoji]]));
  const soonEnd = addDays(today, 2);
  const soon = ev.filter(e => e.s.slice(0, 10) <= soonEnd && !core.isOver(e, now));
  await writeFile(join(dist, 'data/soon.json'), JSON.stringify({ g: generated, src: srcNames, ev: soon }));
  await writeFile(join(dist, 'data/all.json'), JSON.stringify({ g: generated, src: srcNames, ev }));
  await writeFile(join(dist, 'data/status.json'), JSON.stringify({ generated, demo, total: ev.length, sources: report }, null, 1));

  const [tpl, css, app, coreJs, icons] = await Promise.all(['src/index.html', 'src/styles.css', 'src/app.js', 'src/core.js', 'src/icons.svg'].map(f => readFile(join(root, f), 'utf8')));
  const adsense = Object.values(site.ads || {}).some(a => a && a.mode === 'adsense');
  const js = stripJs(coreJs.replace(/^export /gm, '') + '\n' + app);
  const cssMin = minifyCss(css);

  const clientConfig = {
    name: site.name, ads: site.ads, shop: site.shop, news,
    cats: CATEGORIES.map(([id, label, emoji]) => [id, label, emoji]),
    generated, demo,
  };

  const pages = [
    { path: '', title: `${site.name}: things to do in Boston today`, h: 'Everything happening around Boston', st: {} },
    { path: 'tonight', title: `Things to do in Boston tonight | ${site.name}`, h: 'Tonight around Boston', st: { when: 'tonight' } },
    { path: 'this-weekend', title: `Things to do in Boston this weekend | ${site.name}`, h: 'This weekend around Boston', st: { when: 'weekend' } },
    { path: 'free', title: `Free events in Boston today | ${site.name}`, h: 'Free things to do around Boston', st: { free: 1 } },
    { path: 'kids', title: `Kids & family events in Boston | ${site.name}`, h: 'Kids & family events around Boston', st: { kids: 1 } },
    ...core.BORO.map((b, i) => ({ path: slug(b), title: `Things to do ${core.BORO_IN[i]} today | ${site.name}`, h: `Everything happening ${core.BORO_IN[i]}`, st: { b: i } })),
    ...CATEGORIES.filter(([id]) => id !== 'kids').map(([id, label]) => ({ path: slug(label), title: `${label} events in Boston | ${site.name}`, h: `${label} around Boston`, st: { c: [id] } })),
  ];

  const matches = (e, st, when) => core.matchesWhen(e, when, now)
    && (st.b == null || e.b === st.b) && (!st.free || e.f) && (!st.kids || e.k) && (!st.c || st.c.some(c => e.c.includes(c)));

  for (const pg of pages) {
    const base = pg.path ? '../' : './';
    let when = pg.st.when || 'today';
    let list = ev.filter(e => matches(e, pg.st, when));
    if (list.length < 3 && !pg.st.when) { when = 'week'; list = ev.filter(e => matches(e, pg.st, when)); }
    const from = core.whenRange(when, now)[0];
    list.sort((a, b) => core.sortKey(a, from).localeCompare(core.sortKey(b, from)));
    const first = list.slice(0, 20);
    const single = !['week', 'weekend', 'all'].includes(when);
    let html = '', lastHead = '';
    for (const e of first) {
      const head = single ? core.partOfDay(e, now, true) : core.dayLabel(core.sortKey(e, from).slice(0, 10), today);
      if (head !== lastHead) { html += `<h2 class="grp">${core.esc(head)}</h2>`; lastHead = head; }
      html += core.cardHTML(e, { cats, now, base });
    }
    const st = { ...pg.st, when };
    const desc = `${list.length} ${pg.h.replace(/^Everything happening /, 'events ')} ${when === 'week' ? 'this week' : when === 'weekend' ? 'this weekend' : when === 'tonight' ? 'tonight' : 'today'}. ${site.tagline}`;
    const jsonld = {
      '@context': 'https://schema.org', '@type': 'ItemList', name: pg.h,
      itemListElement: first.slice(0, 15).map((e, i) => ({
        '@type': 'ListItem', position: i + 1,
        item: {
          '@type': 'Event', name: e.t, startDate: e.a ? e.s.slice(0, 10) : e.s + nyOffset(e.s),
          ...(e.e ? { endDate: e.e + nyOffset(e.e) } : {}),
          eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', eventStatus: 'https://schema.org/EventScheduled',
          location: { '@type': 'Place', name: e.v || core.BORO[e.b], address: { '@type': 'PostalAddress', streetAddress: e.d || '', addressLocality: core.BORO[e.b], addressRegion: core.BORO[e.b] === 'Rhode Island' ? 'RI' : core.BORO[e.b] === 'New Hampshire' ? 'NH' : 'MA', addressCountry: 'US' } },
          ...(e.g ? { image: [e.g] } : {}), ...(e.u ? { url: e.u } : {}),
          ...(e.f ? { isAccessibleForFree: true } : {}),
        },
      })),
    };
    const out = tpl
      .replaceAll('%%TITLE%%', core.esc(pg.title))
      .replaceAll('%%DESC%%', core.esc(desc))
      .replaceAll('%%CANONICAL%%', core.esc(`${site.url.replace(/\/$/, '')}/${pg.path ? pg.path + '/' : ''}`))
      .replaceAll('%%THEME%%', site.themeColor || '#ff5a36')
      .replaceAll('%%NAME%%', core.esc(site.name))
      .replaceAll('%%YEAR%%', String(new Date().getFullYear()))
      .replaceAll('%%TAGLINE%%', core.esc(site.tagline))
      .replaceAll('%%H1%%', core.esc(pg.h))
      .replace('%%GSV%%', () => site.googleSiteVerification ? `<meta name="google-site-verification" content="${core.esc(site.googleSiteVerification)}">` : '')
      .replaceAll('%%BASE%%', base)
      .replace('%%CSS%%', () => cssMin)
      .replace('%%CONFIG%%', () => JSON.stringify(clientConfig).replace(/</g, '\\u003c'))
      .replace('%%STATE%%', () => JSON.stringify(st))
      .replace('%%AREAPILLS%%', () => core.BORO.map((b, i) => `          <button type="button" data-b="${i}"><i class="dot b${i}"></i>${core.esc(b)}</button>`).join('\n'))
      .replace('%%AREALINKS%%', () => core.BORO.map(b => `<a href="${base}${slug(b)}/">${core.esc(b)}</a>`).join(' · '))
      .replace('%%JSONLD%%', () => JSON.stringify(jsonld).replace(/</g, '\\u003c'))
      .replace('%%LIST%%', () => html || '<p class="empty">Loading events…</p>')
      .replace('%%COUNT%%', String(list.length))
      .replace('%%ICONS%%', () => icons.trim())
      .replace('%%JS%%', () => js);
    const final = out.replace('%%CSP%%', () => cspFor(out, adsense));
    const dir = join(dist, pg.path);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'index.html'), final);

  }

  const siteUrl = site.url.replace(/\/$/, '');
  const info = await renderInfoPages({ root, dist, site, siteUrl });
  pages.push(...info.map(path => ({ path })));
  await writeFile(join(dist, '404.html'), `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found | ${core.esc(site.name)}</title><style>body{font:18px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#fbf8f3;color:#17151c;text-align:center}a{display:inline-block;margin-top:12px;padding:12px 22px;border-radius:99px;background:${site.themeColor};color:#fff;font-weight:800;text-decoration:none}</style><div><div style="font-size:64px">🦞</div><h1>This page took the wrong T.</h1><a href="${core.esc(siteUrl)}/">See what's on around Boston</a></div>`);
  await writeFile(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(p => `<url><loc>${siteUrl}/${p.path ? p.path + '/' : ''}</loc><lastmod>${generated.slice(0, 10)}</lastmod><changefreq>daily</changefreq></url>`).join('\n')}\n</urlset>\n`);
  await writeFile(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`);
  await writeFile(join(dist, 'manifest.webmanifest'), JSON.stringify({
    name: site.name, short_name: site.name, start_url: './', display: 'standalone', background_color: '#fbf8f3', theme_color: site.themeColor,
    icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  }));
    await writeFile(join(dist, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="13" fill="${site.themeColor}"/><path d="M24 7C16.3 7 10 13.1 10 20.6C10 31 24 41 24 41s14-10 14-20.4C38 13.1 31.7 7 24 7z" fill="#fff"/><circle cx="20" cy="19" r="1.9" fill="#2b2233"/><circle cx="28" cy="19" r="1.9" fill="#2b2233"/><path d="M21 23q3 2.8 6 0" fill="none" stroke="#2b2233" stroke-width="1.6" stroke-linecap="round"/><circle cx="16.5" cy="22.5" r="2" fill="#ff7d9c" opacity=".6"/><circle cx="31.5" cy="22.5" r="2" fill="#ff7d9c" opacity=".6"/></svg>`);
  const swVersion = generated.replace(/\D/g, '');
  const sw = (await readFile(join(root, 'src/sw.js'), 'utf8')).replace('%%VERSION%%', swVersion);
  await writeFile(join(dist, 'sw.js'), sw);
  await writeFile(join(dist, '.nojekyll'), '');
  return { pages: pages.length };
}

// Privacy, terms, accessibility and contact: plain pages with no JavaScript at all.
const INFO = [['privacy', 'Privacy'], ['terms', 'Terms of use'], ['accessibility', 'Accessibility'], ['contact', 'Contact']];
const INFO_CSS = `:root{--bg:#fbf8f3;--card:#fff;--ink:#17151c;--ink2:#5d5866;--line:#ece6dc;--brand:#ff5a36;--link:#b8321a;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#121016;--card:#1c1a22;--ink:#f4f1f8;--ink2:#b9b3c4;--line:#2c2934;--link:#ff9c80}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 ui-rounded,"SF Pro Rounded","Segoe UI Variable Display",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:720px;margin:0 auto;padding:0 20px}header{border-bottom:1px solid var(--line)}header .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;height:64px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:19px;color:var(--ink);text-decoration:none}.logo img{width:34px;height:34px}
.home{font-weight:700;color:var(--link)}main{padding:28px 0 40px}h1{font-size:38px;line-height:1.1;letter-spacing:-.03em;margin:8px 0 12px}
h2{font-size:21px;margin:30px 0 6px;letter-spacing:-.01em}.lead{font-size:19px;color:var(--ink2)}a{color:var(--link)}ul{padding-left:22px}li{margin:8px 0}.muted{color:var(--ink2);font-size:15px;margin-top:32px}
.cards{display:grid;gap:12px;margin-top:22px}.cardlink{display:block;padding:16px 18px;border:1px solid var(--line);border-radius:18px;background:var(--card);text-decoration:none;color:var(--ink)}
.cardlink b{display:block;font-size:18px;color:var(--link)}.cardlink span{color:var(--ink2);font-size:16px}.cardlink:hover,.cardlink:focus-visible{border-color:var(--brand)}
a:focus-visible{outline:3px solid var(--brand);outline-offset:2px;border-radius:6px}footer{border-top:1px solid var(--line);padding:20px 0 40px;font-size:15px;color:var(--ink2)}footer nav{display:flex;flex-wrap:wrap;gap:6px 16px}`;
export const infoLinks = base => INFO.map(([p, t]) => `<a href="${base}${p}/">${t}</a>`).join(' · ');

async function renderInfoPages({ root, dist, site, siteUrl }) {
  const email = String(site.ads?.contactEmail || '').trim();
  const updated = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' });
  for (const [path, title] of INFO) {
    const body = (await readFile(join(root, 'src/pages', path + '.html'), 'utf8'))
      .replaceAll('%%NAMEQ%%', encodeURIComponent(site.name)).replaceAll('%%NAME%%', core.esc(site.name))
      .replaceAll('%%EMAIL%%', core.esc(email)).replaceAll('%%UPDATED%%', site.legalUpdated ? core.esc(site.legalUpdated) : updated);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
      + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${sha(INFO_CSS)}; img-src 'self'; base-uri 'none'; form-action 'none'">`
      + `<meta name="referrer" content="strict-origin-when-cross-origin"><title>${title} | ${core.esc(site.name)}</title>`
      + `<meta name="description" content="${title} for ${core.esc(site.name)}, a free guide to things to do in and around Boston.">`
      + `<link rel="canonical" href="${core.esc(siteUrl)}/${path}/"><link rel="icon" href="../icon.svg" type="image/svg+xml"><style>${INFO_CSS}</style></head><body>`
      + `<header><div class="wrap"><a class="logo" href="../"><img src="../icon.svg" alt="" width="34" height="34">${core.esc(site.name)}</a><a class="home" href="../">See what's on →</a></div></header>`
      + `<main class="wrap">${body}</main>`
      + `<footer><div class="wrap"><nav aria-label="Site information">${infoLinks('../')}</nav><p>© ${new Date().getFullYear()} ${core.esc(site.name)}</p></div></footer></body></html>`;
    await mkdir(join(dist, path), { recursive: true });
    await writeFile(join(dist, path, 'index.html'), html);
  }
  return INFO.map(([p]) => p);
}
