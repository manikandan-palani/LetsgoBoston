// Shared by the build (Node, for pre-rendered HTML) and the browser (inlined into the page).
// Times are Boston (Eastern) local strings "YYYY-MM-DDTHH:MM" so no timezone maths is needed in the browser.

// The areas of Greater Boston (named BORO for historical reasons: index = the "b" field of an event).
export const BORO = ['Boston', 'Cambridge & Somerville', 'North Shore', 'MetroWest & Lowell', 'South Shore', 'Worcester area', 'South Coast & Cape', 'Rhode Island', 'New Hampshire'];
export const BORO_IN = ['in Boston', 'in Cambridge & Somerville', 'on the North Shore', 'in MetroWest & Lowell', 'on the South Shore', 'in the Worcester area', 'on the South Coast & Cape', 'in Rhode Island', 'in New Hampshire'];
export const BORO_SHORT = ['Boston', 'Cambridge', 'North Shore', 'MetroWest', 'South Shore', 'Worcester', 'South Coast', 'Rhode Island', 'NH'];

export function nyNow(d = new Date()) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const toUTC = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13) || 0, +s.slice(14, 16) || 0);
const fromUTC = ms => new Date(ms).toISOString().slice(0, 16);
export const addMin = (s, m) => fromUTC(toUTC(s) + m * 60000);
export const addDay = (day, n) => fromUTC(toUTC(day + 'T12:00') + n * 864e5).slice(0, 10);
export const weekday = day => new Date(toUTC(day + 'T12:00')).getUTCDay();
const day = s => s.slice(0, 10);
const time = s => s.slice(11, 16);

export function lastDay(ev) {
  if (!ev.e || ev.e <= ev.s) return day(ev.s);
  const d = day(ev.e);
  return d > day(ev.s) && time(ev.e) < '06:00' ? addDay(d, -1) : d;
}
export function endOf(ev) {
  if (ev.e && ev.e > ev.s) return ev.e;
  return ev.a ? day(ev.s) + 'T23:59' : addMin(ev.s, 150);
}
export const isOver = (ev, now) => endOf(ev) < now;
export const isMultiDay = ev => lastDay(ev) > day(ev.s);
const inRange = (ev, from, to) => day(ev.s) <= to && lastDay(ev) >= from;

/** Returns [fromDay, toDay] for a "when" value, plus an extra predicate. */
export function whenRange(when, now) {
  const today = day(now);
  switch (when) {
    case 'now': return [today, today];
    case 'today': case 'tonight': return [today, today];
    case 'tomorrow': { const t = addDay(today, 1); return [t, t]; }
    case 'weekend': {
      const wd = weekday(today);
      const fri = wd === 6 ? addDay(today, -1) : wd === 0 ? addDay(today, -2) : addDay(today, 5 - wd);
      return [fri < today ? today : fri, addDay(fri, 2)];
    }
    case 'week': return [today, addDay(today, 6)];
    case 'all': return [today, '9999-12-31'];
    default: if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return [when, when];
      return [today, today];
  }
}

export function matchesWhen(ev, when, now) {
  if (isOver(ev, now)) return false;
  const [from, to] = whenRange(when, now);
  if (!inRange(ev, from, to)) return false;
  if (when === 'now') return ev.s <= now;
  if (when === 'tonight') return ev.s <= now ? time(now) >= '17:00' || time(endOf(ev)) >= '19:00' : !ev.a && time(ev.s) >= '17:00';
  if (when === 'weekend' && day(ev.s) === from && weekday(from) === 5 && !ev.a && !isMultiDay(ev)) return time(ev.s) >= '17:00';
  return true;
}

/** Sort key that puts ongoing/all-day things after timed events on the same day. */
export function sortKey(ev, fromDay) {
  const d = day(ev.s) < fromDay ? fromDay : day(ev.s);
  return (ev.a || isMultiDay(ev) || day(ev.s) < fromDay) ? d + 'T99' + ev.t : d + 'T' + time(ev.s);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function fmtClock(s) {
  let h = +s.slice(11, 13); const m = s.slice(14, 16);
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return [m === '00' ? `${h}` : `${h}:${m}`, ap];
}
export const fmtDay = d => `${DOW[weekday(d)]}, ${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
export function dayLabel(d, today) {
  if (d === today) return 'Today';
  if (d === addDay(today, 1)) return 'Tomorrow';
  if (d < addDay(today, 7)) return `${DOW_LONG[weekday(d)]}, ${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
  return fmtDay(d);
}
export function fmtWhen(ev) {
  const ld = lastDay(ev);
  if (ld > day(ev.s)) return `${fmtDay(day(ev.s))} – ${fmtDay(ld)}`;
  if (ev.a) return `${fmtDay(day(ev.s))} · All day`;
  const [a, ap] = fmtClock(ev.s);
  let out = `${fmtDay(day(ev.s))} · ${a} ${ap}`;
  if (ev.e && ev.e > ev.s) { const [b, bp] = fmtClock(ev.e); out += ` – ${b} ${bp}`; }
  return out;
}

export function partOfDay(ev, now, single) {
  if (ev.s <= now && !isOver(ev, now) && single) return ev.a || isMultiDay(ev) ? 'All day & ongoing' : 'Happening now';
  if (ev.a || isMultiDay(ev)) return 'All day & ongoing';
  const h = +ev.s.slice(11, 13);
  return h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Late night';
}
const PART_ORDER = ['Happening now', 'Morning', 'Afternoon', 'Evening', 'Late night', 'All day & ongoing'];
export const partRank = p => PART_ORDER.indexOf(p);

export function distanceMi(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
  return 7917.5 * Math.asin(Math.sqrt(a));
}

/** A cute category icon from the inline SVG sprite. */
export function icon(id, cls = '') {
  return `<svg class="ic ${cls}" aria-hidden="true" focusable="false"><use href="#i-${/^[a-z]+$/.test(id) ? id : 'community'}"/></svg>`;
}

/** One result card. `cats` maps category id -> [label, emoji]. */
export function cardHTML(ev, { cats, now, saved = false, dist = null, base = '' }) {
  let whenCol;
  if (ev.a || isMultiDay(ev)) whenCol = `<b class="w-all">${isMultiDay(ev) && day(ev.s) < day(now) ? 'On<br>now' : 'All<br>day'}</b>`;
  else { const [t, ap] = fmtClock(ev.s); whenCol = `<b>${t}</b><small>${ap}</small>`; }
  const live = ev.s <= now && !isOver(ev, now) && !ev.a && !isMultiDay(ev);
  const chips = (ev.c || []).slice(0, 2).map(c => cats[c] ? `<span>${icon(c, 'sm')}${esc(cats[c][0])}</span>` : '').join('');
  const price = ev.f ? '<span class="free">Free</span>' : ev.p ? `<span class="price">${esc(ev.p)}</span>` : '';
  const kid = ev.k && !(ev.c || []).includes('kids') ? `<span>${icon('kids', 'sm')}Kids</span>` : '';
  const d = dist != null ? `<span class="dist">${dist < 0.1 ? 'Right here' : dist.toFixed(1) + ' mi'}</span>` : '';
  const c0 = (ev.c || [])[0] || 'community';
  const img = ev.g ? `<img src="${esc(ev.g)}" alt="" loading="lazy" decoding="async" width="88" height="88" referrerpolicy="no-referrer">` : `<div class="ph c-${esc(c0)}">${icon(c0)}</div>`;
  return `<article class="card${live ? ' live' : ''}" data-id="${ev.i}">`
    + `<div class="when">${live ? '<i class="pulse" title="Happening now"></i>' : ''}${whenCol}</div>`
    + `<div class="body"><h3><a href="${base}?e=${ev.i}" class="hit">${esc(ev.t)}</a></h3>`
    + `<p class="where"><i class="dot b${ev.b}"></i>${esc(ev.v || 'See details')}<span class="bo"> · ${BORO_SHORT[ev.b]}</span></p>`
    + `<p class="chips">${price}${chips}${kid}${d}</p></div>`
    + `<div class="thumb">${img}</div>`
    + `<button class="heart" type="button" aria-label="Save" aria-pressed="${saved}" data-save="${ev.i}">${saved ? '♥' : '♡'}</button>`
    + `</article>`;
}
