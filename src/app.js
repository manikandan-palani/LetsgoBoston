// Browser app. core.js is inlined above this file at build time.
(function () {
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const CFG = JSON.parse($('#cfg').textContent);
const BASE = window.BASE || './';
const CATS = Object.fromEntries(CFG.cats.map(([id, label, emoji]) => [id, [label, emoji]]));
const PAGE = 40;
const WHEN_LABEL = { now: 'Happening right now', today: 'Today', tonight: 'Tonight', tomorrow: 'Tomorrow', weekend: 'This weekend', week: 'Next 7 days', all: 'Coming up' };

let events = [], allLoaded = false, srcNames = [], generated = CFG.generated;
let list = [], shown = 0, userPos = null;
let saved = new Set(JSON.parse(localStorage.getItem('saved') || '[]'));

/* ---------------- state <-> URL ---------------- */
const pageState = JSON.parse($('#st').textContent);
const defaults = () => ({ when: pageState.when || 'today', b: pageState.b ?? null, c: pageState.c || [], free: !!pageState.free, kids: !!pageState.kids });
const state = { when: 'today', b: null, c: [], free: false, kids: false, q: '', near: false, saved: false };
Object.assign(state, { when: pageState.when || 'today', b: pageState.b ?? null, c: pageState.c || [], free: !!pageState.free, kids: !!pageState.kids });
(function readUrl() {
  const p = new URLSearchParams(location.search);
  const w = p.get('when');
  if (w && (WHEN_LABEL[w] || /^\d{4}-\d{2}-\d{2}$/.test(w))) state.when = w;
  if (p.has('b')) { const b = parseInt(p.get('b'), 10); state.b = b >= 0 && b < BORO.length ? b : null; }
  if (p.get('c')) state.c = p.get('c').split(',').filter(c => CATS[c]);
  if (p.get('free')) state.free = true;
  if (p.get('kids')) state.kids = true;
  if (p.get('q')) state.q = p.get('q').slice(0, 80);
  if (p.get('saved')) state.saved = true;
})();
function writeUrl() {
  const p = new URLSearchParams();
  if (state.when !== (pageState.when || 'today')) p.set('when', state.when);
  if (state.b !== (pageState.b ?? null)) p.set('b', state.b ?? '');
  if (state.c.join() !== (pageState.c || []).join()) p.set('c', state.c.join(','));
  if (state.free && !pageState.free) p.set('free', 1);
  if (state.kids && !pageState.kids) p.set('kids', 1);
  if (state.q) p.set('q', state.q);
  if (state.saved) p.set('saved', 1);
  const qs = p.toString();
  try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '')); } catch (e) {}
}

/* ---------------- data ---------------- */
function prep(evs) {
  for (const e of evs) {
    e.c = e.c || [];
    e._q = `${e.t} ${e.v || ''} ${e.d || ''} ${BORO[e.b]} ${e.c.map(c => CATS[c] ? CATS[c][0] : '').join(' ')} ${e.f ? 'free' : ''} ${e.k ? 'kids family children' : ''} ${e.n || ''} ${srcNames[e.o] || ''}`.toLowerCase();
  }
  return evs;
}
async function load(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  const j = await r.json();
  srcNames = j.src || srcNames; generated = j.g || generated;
  return prep(j.ev);
}
let allPromise = null;
function loadAll() {
  if (!allPromise) allPromise = load(BASE + 'data/all.json').then(evs => { events = evs; allLoaded = true; }).catch(() => { allPromise = null; });
  return allPromise;
}
const needsAll = () => !['now', 'today', 'tonight', 'tomorrow'].includes(state.when) || state.saved || state.q.length > 0;

/* ---------------- filtering ---------------- */
function baseMatch(e, now, skipCats) {
  if (state.saved) return saved.has(e.i) && !isOver(e, now);
  if (!matchesWhen(e, state.when, now)) return false;
  if (state.b != null && e.b !== state.b) return false;
  if (state.free && !e.f) return false;
  if (state.kids && !e.k) return false;
  if (!skipCats && state.c.length && !state.c.some(c => e.c.includes(c))) return false;
  if (state.q) {
    for (const term of state.q.toLowerCase().split(/\s+/).filter(Boolean)) if (!e._q.includes(term)) return false;
  }
  return true;
}

function compute() {
  const now = nyNow();
  const from = state.saved ? now.slice(0, 10) : whenRange(state.when, now)[0];
  const pre = events.filter(e => baseMatch(e, now, true));
  // counts per category (ignoring the category filter itself)
  const counts = {};
  for (const e of pre) for (const c of e.c) counts[c] = (counts[c] || 0) + 1;
  list = state.c.length ? pre.filter(e => state.c.some(c => e.c.includes(c))) : pre;
  if (state.near && userPos) {
    for (const e of list) e._d = e.y ? distanceMi(userPos[0], userPos[1], e.y, e.x) : 999;
    list.sort((a, b) => a._d - b._d || a.s.localeCompare(b.s));
  } else {
    for (const e of list) e._k = sortKey(e, from);
    list.sort((a, b) => a._k < b._k ? -1 : a._k > b._k ? 1 : 0);
  }
  return { counts, now, from };
}

/* ---------------- rendering ---------------- */
let ctx = null;
function render() {
  ctx = compute();
  renderControls(ctx.counts);
  renderHeading();
  renderTopAd();
  renderHighlights();
  shown = 0;
  $('#results').innerHTML = list.length ? '' : emptyHTML();
  renderMore();
  writeUrl();
}

function renderHeading() {
  let h;
  if (state.saved) h = '♥ Your saved events';
  else {
    const when = /^\d{4}-/.test(state.when) ? dayLabel(state.when, nyNow().slice(0, 10)) : WHEN_LABEL[state.when];
    const what = [state.free ? 'Free' : '', state.c.length === 1 ? CATS[state.c[0]][0].toLowerCase().replace(/^./, m => m.toUpperCase()) : state.c.length ? 'Picked things' : '', state.kids ? 'for kids' : ''].filter(Boolean).join(' ');
    const where = state.near && userPos ? 'near you' : state.b != null ? BORO_IN[state.b] : 'around Boston';
    h = what ? `${what} · ${when.toLowerCase()} ${where}` : `${when} ${where}`;
    h = h.charAt(0).toUpperCase() + h.slice(1);
    if (state.q) h = `“${state.q}” · ${when.toLowerCase()} ${where}`;
  }
  $('#h1').textContent = h;
  $('#count').textContent = list.length.toLocaleString();
  $('#countLbl').textContent = list.length === 1 ? 'thing to do' : 'things to do';
  const ago = Math.round((Date.now() - Date.parse(generated)) / 36e5);
  $('#updated').textContent = (CFG.demo ? 'demo data · ' : '') + (ago < 1 ? 'updated just now' : `updated ${ago}h ago`);
  document.title = `${h} | ${CFG.name}`;
}

function emptyHTML() {
  if (state.saved) return '<div class="empty"><b>♡</b>No saved events yet. Tap the heart on any event to keep it here.</div>';
  return `<div class="empty"><b>🔭</b>Nothing matches right now.<br>Try another day or fewer filters.<br><button type="button" class="btn" data-act="widen">Show me everything this week</button></div>`;
}

function renderMore() {
  if (shown >= list.length) return;
  const isMobile = matchMedia('(max-width: 980px)').matches;
  const single = !['week', 'weekend', 'all'].includes(state.when) && !state.saved;
  const today = ctx.now.slice(0, 10);
  let html = '';
  let lastHead = shown ? list[shown - 1]._h : '';
  const end = Math.min(list.length, shown + PAGE);
  for (let i = shown; i < end; i++) {
    const e = list[i];
    if (!(state.near && userPos)) {
      e._h = single ? partOfDay(e, ctx.now, true) : dayLabel((e._k || e.s).slice(0, 10), today);
      if (e._h !== lastHead) { html += `<h2 class="grp">${esc(e._h)}</h2>`; lastHead = e._h; }
    }
    html += cardHTML(e, { cats: CATS, now: ctx.now, saved: saved.has(e.i), dist: state.near && userPos && e.y ? e._d : null, base: BASE });
    if (i === Math.min(4, list.length - 1)) html += adHTML('list');
    if (isMobile && i === Math.min(13, list.length - 1)) html += '<div class="shop-inline"></div>';
  }
  shown = end;
  $('#results').insertAdjacentHTML('beforeend', html);
  placeShop();
}

function renderControls(counts) {
  for (const b of $$('#when [data-when]')) b.setAttribute('aria-pressed', !state.saved && state.when === b.dataset.when);
  const dateOn = /^\d{4}-/.test(state.when);
  $('.pill-date').classList.toggle('on', dateOn && !state.saved);
  $('.pill-date span').textContent = dateOn ? '📅 ' + fmtDay(state.when) : '📅 Pick a day';
  for (const b of $$('#where [data-b]')) b.setAttribute('aria-pressed', !state.near && String(state.b ?? '') === b.dataset.b);
  $('#where [data-near]').setAttribute('aria-pressed', state.near);
  for (const b of $$('#what button')) {
    const id = b.dataset.c, n = counts[id] || 0;
    b.setAttribute('aria-pressed', state.c.includes(id));
    b.classList.toggle('zero', !n && !state.c.includes(id));
    b.querySelector('.n').textContent = n > 999 ? '999+' : n;
  }
  $('#free').checked = state.free;
  $('#kids').checked = state.kids;
  $('#savedBtn').setAttribute('aria-pressed', state.saved);
  $('#savedCount').textContent = saved.size || '';
  const d = defaults();
  $('#reset').hidden = !(state.c.join() !== d.c.join() || state.free !== d.free || state.kids !== d.kids || state.q || state.b !== d.b || state.near || state.saved || state.when !== d.when);
}

function renderHighlights() {
  const box = $('#highlights');
  const picks = state.saved || state.q ? [] : list.filter(e => !e.a && (e.g || e.u || e.n)).slice(0, 60)
    .sort((a, b) => (b.g ? 2 : 0) + (b.u ? 1 : 0) - (a.g ? 2 : 0) - (a.u ? 1 : 0)).filter((e, i, arr) => arr.findIndex(x => x.t === e.t) === i).slice(0, 10);
  box.hidden = picks.length < 3;
  if (box.hidden) return;
  const arrow = (dir, label, d) => `<button type="button" class="hl-nav ${dir}" data-hl="${dir === 'prev' ? -1 : 1}" aria-label="${label}"${dir === 'prev' ? ' hidden' : ''}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  box.innerHTML = `<h2>✨ Don't miss</h2><div class="hl-wrap">${arrow('prev', 'Show earlier picks', 'M15 5l-7 7 7 7')}<div class="hl-row">${picks.map(e => `<button type="button" class="hl" data-open="${e.i}">${e.g ? `<img src="${esc(e.g)}" alt="" loading="lazy" decoding="async" width="240" height="135" referrerpolicy="no-referrer">` : `<div class="ph c-${esc(e.c[0] || 'community')}">${icon(CATS[e.c[0]] ? e.c[0] : 'community')}</div>`}<div><b>${esc(e.t)}</b><small>${esc(e.a ? 'All day' : fmtClock(e.s).join(' '))} · ${esc(e.v || BORO[e.b])}</small></div></button>`).join('')}</div>${arrow('next', 'Show more picks', 'M9 5l7 7-7 7')}</div>`;
  const row = box.querySelector('.hl-row');
  const prev = box.querySelector('.hl-nav.prev'), next = box.querySelector('.hl-nav.next');
  const sync = () => {
    prev.hidden = row.scrollLeft < 8;
    next.hidden = row.scrollLeft + row.clientWidth >= row.scrollWidth - 8;
  };
  box.querySelectorAll('.hl-nav').forEach(b => b.addEventListener('click', () => {
    row.scrollBy({ left: Number(b.dataset.hl) * Math.max(240, row.clientWidth - 120), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }));
  row.addEventListener('scroll', sync, { passive: true });
  requestAnimationFrame(sync);
}

/* ---------------- ads + shop ---------------- */
// Only web and email links are ever put in an href; anything else (javascript:, data:) becomes "#".
function safeLink(u) { return /^(https?:\/\/|mailto:)/i.test(String(u || '').trim()) ? String(u).trim() : '#'; }
function safeImg(u) {
  u = String(u || '').trim();
  if (/^https:\/\//i.test(u)) return u;
  // a picture you uploaded to the static/ folder, e.g. "ads/pizza.jpg"
  return /^[\w-]+(\/[\w.-]+)*\.(jpe?g|png|webp|gif|svg)$/i.test(u) && !u.includes('..') ? BASE + u : '';
}
const ADS = CFG.ads || {};
const contact = () => {
  const mail = String(ADS.contactEmail || '').trim();
  return { mail, href: /^[^\s@<>"]+@[^\s@<>"]+$/.test(mail) ? `mailto:${mail}?subject=${encodeURIComponent('Advertising on ' + CFG.name)}` : '#' };
};
function adHTML(where) {
  const a = ADS[where];
  if (!a || !a.mode || a.mode === 'off') return '';
  if (a.mode === 'adsense') return `<div class="ad-wrap ad-${where}"><span class="tag">Ad</span><ins class="adsbygoogle ad-google" data-ad-client="${esc(ADS.adsenseClient)}" data-ad-slot="${esc(a.adsenseSlot)}" data-ad-format="${where === 'top' ? 'horizontal' : 'auto'}" data-full-width-responsive="true"></ins></div>`;
  if (a.mode === 'forsale') {
    const c = contact();
    if (where === 'top') return `<a class="ad-strip forsale" href="${esc(c.href)}" rel="nofollow"><span class="ad-ico">${icon('markets')}</span><span class="ad-txt"><b>This ad space is for sale</b><small>Reach people around Boston looking for things to do${c.mail ? ` · ${esc(c.mail)}` : ''}</small></span><span class="ad-cta">Advertise here →</span></a>`;
    return `<a class="ad-card forsale" href="${esc(c.href)}" rel="nofollow"><span class="tag">Ad space</span><span class="ad-ico">${icon('nightlife')}</span><b>Your ad here</b><p>This space is for sale. Put your venue, show or brand in front of people planning their day.</p><span class="btn">Advertise here</span>${c.mail ? `<small>${esc(c.mail)}</small>` : ''}</a>`;
  }
  const img = safeImg(a.image);
  const link = safeLink(a.link);
  if (where === 'top') return `<a class="ad-strip" href="${esc(link)}" target="_blank" rel="sponsored noopener noreferrer">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="ad-ico">${icon('nightlife')}</span>`}<span class="ad-txt"><b>${esc(a.title)}</b><small>${esc(a.text)}</small></span><span class="ad-cta">${esc(a.cta || 'Learn more')} →</span><span class="tag">Sponsored</span></a>`;
  return `<a class="ad-card" href="${esc(link)}" target="_blank" rel="sponsored noopener noreferrer"><span class="tag">Sponsored</span>${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="ad-ico">${icon('nightlife')}</span>`}<b>${esc(a.title)}</b><p>${esc(a.text)}</p><span class="btn">${esc(a.cta || 'Learn more')}</span></a>`;
}
let adsenseLoaded = false;
function activateAds() {
  if (!document.querySelector('ins.adsbygoogle:not([data-adsbygoogle-status])')) return;
  if (!adsenseLoaded) {
    adsenseLoaded = true;
    const sc = document.createElement('script');
    sc.async = true; sc.crossOrigin = 'anonymous';
    sc.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ADS.adsenseClient || '')}`;
    document.head.appendChild(sc);
  }
  for (const el of document.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])')) { try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {} }
}
function shopHTML() {
  const s = CFG.shop;
  if (!s || !s.enabled) return '';
  const img = safeImg(s.image);
  return `<a class="promo shop" href="${esc(safeLink(s.link))}" target="_blank" rel="noopener noreferrer"><span class="tag">${esc(s.label || 'Shop')}</span>${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span><b>${esc(s.title)}</b><p>${esc(s.text)}</p><span class="row2"><span class="price">${esc(s.price)}</span><span class="btn">${esc(s.cta || 'Buy now')}</span></span></span></a>`;
}
// The shop card and the ad under it travel together: side column on wide screens, inside the list on phones.
let shopEl = null;
function placeShop() {
  if (!shopEl) { shopEl = document.createElement('div'); shopEl.className = 'promo-stack'; shopEl.innerHTML = shopHTML() + adHTML('side'); }
  if (!shopEl.innerHTML) return;
  const inline = document.querySelector('.shop-inline');
  const target = matchMedia('(max-width: 980px)').matches && inline ? inline : $('#shopSlot');
  if (shopEl.parentNode !== target) target.appendChild(shopEl);
  activateAds();
}
function renderTopAd() {
  const el = $('#adTop');
  if (!el.dataset.done) { el.dataset.done = 1; el.innerHTML = adHTML('top'); activateAds(); }
  el.hidden = state.saved || !el.innerHTML;
}

/* ---------------- sidebar ---------------- */
function renderSide() {
  const news = CFG.news || [];
  $('#newsBox').hidden = !news.length;
  $('#news').innerHTML = news.map(n => `<li><a href="${esc(safeLink(n.url))}" target="_blank" rel="noopener noreferrer">${esc(n.title)}<small>${esc(n.source)}</small></a></li>`).join('');
}

/* ---------------- detail sheet ---------------- */
function mapsUrl(e) {
  const q = e.y ? `${e.y},${e.x}` : `${e.v || ''} ${e.d || ''} ${BORO[e.b]}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
function gcalUrl(e) {
  const f = s => s.replace(/[-:]/g, '') + (s.length === 16 ? '00' : '');
  const end = e.e && e.e > e.s ? e.e : addMin(e.s, 120);
  const dates = e.a ? `${e.s.slice(0, 10).replace(/-/g, '')}/${addDay(lastDay(e), 1).replace(/-/g, '')}` : `${f(e.s)}/${f(end)}`;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.t)}&dates=${dates}&ctz=America/New_York&location=${encodeURIComponent([e.v, e.d, BORO[e.b]].filter(Boolean).join(', '))}&details=${encodeURIComponent((e.n || '') + (e.u ? '\n\n' + e.u : ''))}`;
}
function icsFile(e) {
  const f = s => s.replace(/[-:]/g, '') + '00';
  const end = e.e && e.e > e.s ? e.e : addMin(e.s, 120);
  const x = s => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const when = e.a ? `DTSTART;VALUE=DATE:${e.s.slice(0, 10).replace(/-/g, '')}\r\nDTEND;VALUE=DATE:${addDay(lastDay(e), 1).replace(/-/g, '')}` : `DTSTART;TZID=America/New_York:${f(e.s)}\r\nDTEND;TZID=America/New_York:${f(end)}`;
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//${CFG.name}//EN\r\nBEGIN:VEVENT\r\nUID:${e.i}@letsgo.boston\r\nDTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}\r\n${when}\r\nSUMMARY:${x(e.t)}\r\nLOCATION:${x([e.v, e.d, BORO[e.b]].filter(Boolean).join(', '))}\r\nDESCRIPTION:${x((e.n || '') + (e.u ? ' ' + e.u : ''))}\r\n${e.u ? `URL:${e.u}\r\n` : ''}END:VEVENT\r\nEND:VCALENDAR\r\n`;
}

let openId = null;
function openSheet(id, push = true) {
  const e = events.find(x => x.i === id);
  if (!e) { if (!allLoaded) loadAll().then(() => events.some(x => x.i === id) && openSheet(id, push)); return; }
  openId = id;
  const cat = e.c[0];
  const isSaved = saved.has(e.i);
  const price = e.f ? '<b class="ok">Free</b>' : e.p ? esc(e.p) : 'See organizer for price';
  $('#sheet').innerHTML = `<button class="sh-x" type="button" data-act="close" aria-label="Close">✕</button>`
    + (e.g ? `<img class="sh-img" src="${esc(e.g)}" alt="" referrerpolicy="no-referrer">` : `<div class="sh-ph c-${esc(cat)}">${icon(cat)}</div>`)
    + `<div class="sh-body"><h2 id="sheetTitle">${esc(e.t)}</h2>`
    + `<p class="chips">${e.f ? '<span class="free">Free</span>' : ''}${e.c.map(c => CATS[c] ? `<span>${icon(c, 'sm')}${esc(CATS[c][0])}</span>` : '').join('')}${e.k && !e.c.includes('kids') ? `<span>${icon('kids', 'sm')}Kids</span>` : ''}</p>`
    + `<div class="facts">`
    + `<div class="fact"><span class="i">🕒</span><span>${esc(fmtWhen(e))}</span></div>`
    + `<div class="fact"><span class="i">📍</span><span>${esc(e.v || 'Location in details')}<small>${esc([e.d, BORO[e.b]].filter(Boolean).join(' · '))}</small></span></div>`
    + `<div class="fact"><span class="i">🎟️</span><span>${price}</span></div>`
    + `</div><div class="actions">`
    + (e.u ? `<a class="btn brand" href="${esc(safeLink(e.u))}" target="_blank" rel="noopener noreferrer">${e.f ? 'More info' : 'Tickets & info'} ↗</a>` : '')
    + `<a class="btn ghost" href="${mapsUrl(e)}" target="_blank" rel="noopener">🗺️ Directions</a>`
    + `<button class="btn ghost" type="button" data-act="cal">📅 Add to calendar</button>`
    + `<button class="btn ghost" type="button" data-act="share">↗ Share</button>`
    + `<button class="btn ghost" type="button" data-save="${e.i}" aria-pressed="${isSaved}">${isSaved ? '♥ Saved' : '♡ Save'}</button>`
    + `</div>${e.n ? `<p class="desc">${esc(e.n)}</p>` : ''}`
    + `<p class="src">Source: ${esc(srcNames[e.o] || 'public listing')}. Details can change, so check with the organizer before you go.${contact().mail ? ` <a href="mailto:${esc(contact().mail)}?subject=${encodeURIComponent('Remove or fix a listing: ' + e.t.slice(0, 80))}&amp;body=${encodeURIComponent('Event: ' + e.t + '\nLink: ' + location.origin + location.pathname + '?e=' + e.i + '\n\nWhat should we change or remove?\n')}">Report or remove this listing</a>` : ''}</p></div>`;
  const d = $('#sheet');
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  if (push) { try { const p = new URLSearchParams(location.search); p.set('e', id); history.pushState({ e: id }, '', `${location.pathname}?${p}`); } catch (e) {} }
}
function closeSheet(fromPop) {
  const d = $('#sheet');
  if (d.open) d.close();
  openId = null;
  if (fromPop) return;
  if (history.state && history.state.e) history.back();
  else { try { const p = new URLSearchParams(location.search); p.delete('e'); history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : '')); } catch (e) {} }
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2200);
}

function toggleSave(id) {
  saved.has(id) ? saved.delete(id) : saved.add(id);
  localStorage.setItem('saved', JSON.stringify([...saved]));
  const on = saved.has(id);
  for (const b of $$(`[data-save="${id}"]`)) {
    b.setAttribute('aria-pressed', on);
    b.textContent = b.classList.contains('heart') ? (on ? '♥' : '♡') : (on ? '♥ Saved' : '♡ Save');
  }
  $('#savedCount').textContent = saved.size || '';
  toast(on ? '♥ Saved. Tap the heart up top to see your list' : 'Removed from saved');
  if (state.saved) render();
}

/* ---------------- events ---------------- */
function set(patch) {
  Object.assign(state, patch);
  if (needsAll() && !allLoaded) { loadAll().then(render); }
  render();
  if (window.scrollY > 300) $('.filters').scrollIntoView({ block: 'start' });
}

function wire() {
  // category tiles
  $('#what').innerHTML = CFG.cats.map(([id, label, emoji]) => `<button type="button" data-c="${id}" aria-pressed="false"><span class="em c-${id}">${icon(id)}</span>${esc(label)}<span class="n"></span></button>`).join('');

  $('#when').addEventListener('click', ev => { const b = ev.target.closest('[data-when]'); if (b) set({ when: b.dataset.when, saved: false }); });
  $('#date').addEventListener('change', ev => { if (ev.target.value) set({ when: ev.target.value, saved: false }); });
  $('#date').min = nyNow().slice(0, 10);
  $('#where').addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.near) return nearMe();
    set({ b: b.dataset.b === '' ? null : +b.dataset.b, near: false, saved: false });
  });
  $('#what').addEventListener('click', ev => {
    const b = ev.target.closest('[data-c]'); if (!b) return;
    const id = b.dataset.c;
    set({ c: state.c.includes(id) ? state.c.filter(x => x !== id) : [...state.c, id], saved: false });
  });
  $('#free').addEventListener('change', ev => set({ free: ev.target.checked, saved: false }));
  $('#kids').addEventListener('change', ev => set({ kids: ev.target.checked, saved: false }));
  $('#reset').addEventListener('click', () => { $('#q').value = ''; set({ ...defaults(), q: '', near: false, saved: false, _autoAll: false }); });
  $('#savedBtn').addEventListener('click', () => { if (!allLoaded) loadAll().then(render); set({ saved: !state.saved }); });
  $('#themeBtn').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    localStorage.setItem('theme', document.documentElement.dataset.theme);
  });

  const q = $('#q'); q.value = state.q;
  let t;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => {
    const was = state.q;
    state.q = q.value.trim();
    // searching from the default view looks at everything coming up, not just today
    if (state.q && !was && state.when === 'today') { state.when = 'all'; state._autoAll = true; }
    if (!state.q && state._autoAll) { state.when = 'today'; state._autoAll = false; }
    if (needsAll() && !allLoaded) loadAll().then(render);
    render();
  }, 90); });
  q.addEventListener('keydown', ev => { if (ev.key === 'Enter') { q.blur(); $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  addEventListener('keydown', ev => { if (ev.key === '/' && document.activeElement !== q && !$('#sheet').open) { ev.preventDefault(); q.focus(); } });

  document.addEventListener('click', ev => {
    const s = ev.target.closest('[data-save]');
    if (s) { ev.preventDefault(); toggleSave(s.dataset.save); return; }
    const o = ev.target.closest('[data-open]');
    if (o) { openSheet(o.dataset.open); return; }
    const hit = ev.target.closest('.card .hit');
    if (hit && !ev.metaKey && !ev.ctrlKey && events.length) { ev.preventDefault(); openSheet(hit.closest('.card').dataset.id); return; }
    const a = ev.target.closest('[data-act]');
    if (!a) return;
    const e = events.find(x => x.i === openId);
    if (a.dataset.act === 'close') closeSheet();
    if (a.dataset.act === 'widen') { $('#q').value = ''; set({ when: 'week', c: [], free: false, kids: false, q: '', b: null, near: false }); }
    if (a.dataset.act === 'cal' && e) {
      const url = URL.createObjectURL(new Blob([icsFile(e)], { type: 'text/calendar' }));
      const choice = document.createElement('a'); choice.href = url; choice.download = `${e.t.slice(0, 40).replace(/[^\w]+/g, '-')}.ics`;
      if (/android/i.test(navigator.userAgent)) window.open(gcalUrl(e), '_blank'); else choice.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('📅 Added. Open the file to save it to your calendar');
    }
    if (a.dataset.act === 'share' && e) {
      const url = location.href;
      if (navigator.share) navigator.share({ title: e.t, text: `${e.t} · ${fmtWhen(e)}`, url }).catch(() => {});
      else navigator.clipboard.writeText(url).then(() => toast('🔗 Link copied'));
    }
  });
  $('#sheet').addEventListener('click', ev => { if (ev.target === $('#sheet')) closeSheet(); });
  $('#sheet').addEventListener('cancel', ev => { ev.preventDefault(); closeSheet(); });
  addEventListener('popstate', () => {
    const id = new URLSearchParams(location.search).get('e');
    if (id) openSheet(id, false); else closeSheet(true);
  });

  // infinite scroll
  new IntersectionObserver(es => { if (es[0].isIntersecting && list.length) renderMore(); }, { rootMargin: '1200px' }).observe($('#more'));
  matchMedia('(max-width: 980px)').addEventListener('change', placeShop);
}

function nearMe() {
  if (state.near) return set({ near: false });
  if (!navigator.geolocation) return toast('Your browser can’t share location');
  toast('📍 Finding you…');
  navigator.geolocation.getCurrentPosition(p => {
    userPos = [p.coords.latitude, p.coords.longitude];
    set({ near: true, b: null, saved: false });
    toast('📍 Showing the closest events first');
  }, () => toast('Location is off. You can pick an area instead'), { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
}

/* ---------------- boot ---------------- */
// A dead image link shows the category emoji tile instead of a broken picture.
addEventListener('error', ev => {
  const img = ev.target;
  if (!(img instanceof HTMLImageElement) || img.dataset.dead) return;
  img.dataset.dead = 1;
  const card = img.closest('.card, .hl, .sheet');
  const e = card && events.find(x => x.i === (card.dataset.id || card.dataset.open || openId));
  const cat = e && e.c[0] || 'community';
  const ph = document.createElement('div');
  ph.className = `ph c-${cat}${img.classList.contains('sh-img') ? ' sh-ph' : ''}`;
  ph.innerHTML = icon(CATS[cat] ? cat : 'community');
  img.replaceWith(ph);
}, true);

wire();
renderSide();
placeShop();
renderControls({});
const first = needsAll() ? loadAll() : load(BASE + 'data/soon.json').then(evs => { if (!allLoaded) events = evs; });
first.then(() => {
  render();
  const id = new URLSearchParams(location.search).get('e');
  if (id) openSheet(id, false);
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1500));
  idle(() => loadAll());
}).catch(() => { $('#results').insertAdjacentHTML('afterbegin', '<p class="empty">Couldn’t load events. Check your connection and refresh.</p>'); });

if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => navigator.serviceWorker.register(BASE + 'sw.js').catch(() => {}));
})();
