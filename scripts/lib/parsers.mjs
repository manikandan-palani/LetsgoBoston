// Tiny, dependency-free parsers for iCalendar and RSS/Atom.
import { toNyLocal } from './util.mjs';

/* ---------------- iCalendar (RFC 5545) ---------------- */

function icsUnescape(v = '') {
  return v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
}

/** Parse an ICS date value into NY local "YYYY-MM-DDTHH:MM" plus allDay flag. */
export function icsDate(value, params = {}) {
  if (!value) return { t: null, allDay: false };
  const v = value.trim();
  if (/^\d{8}$/.test(v) || params.VALUE === 'DATE') {
    return { t: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T00:00`, allDay: true };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return { t: null, allDay: false };
  const [, y, mo, d, h, mi, , z] = m;
  if (z) return { t: toNyLocal(new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi))), allDay: false };
  // Floating or TZID time. Almost every Boston-area feed uses America/New_York; treat others as local too.
  return { t: `${y}-${mo}-${d}T${h}:${mi}`, allDay: false };
}

export function parseICS(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  let cur = null, depth = 0;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; depth = 0; continue; }
    if (!cur) continue;
    if (line.startsWith('BEGIN:')) { depth++; continue; }
    if (line.startsWith('END:') && depth > 0) { depth--; continue; }
    if (line === 'END:VEVENT') { events.push(cur); cur = null; continue; }
    if (depth) continue; // skip VALARM etc.
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const [name, ...paramParts] = line.slice(0, idx).split(';');
    const params = Object.fromEntries(paramParts.map(p => p.split('=')).map(([k, v]) => [k?.toUpperCase(), v]));
    const key = name.toUpperCase();
    const val = line.slice(idx + 1);
    if (key === 'DTSTART' || key === 'DTEND') cur[key] = icsDate(val, params);
    else if (key === 'CATEGORIES') cur.CATEGORIES = [...(cur.CATEGORIES || []), ...icsUnescape(val).split(',')];
    else if (!(key in cur)) cur[key] = icsUnescape(val);
  }
  return events;
}

/* ---------------- RSS / Atom ---------------- */

function tag(block, name) {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i');
  const m = block.match(re);
  if (!m) return '';
  return m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim();
}
function tags(block, name) {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'gi');
  return [...block.matchAll(re)].map(m => m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim());
}
function attr(block, name, attribute) {
  const m = block.match(new RegExp(`<${name}\\s[^>]*${attribute}=["']([^"']+)["']`, 'i'));
  return m ? m[1] : '';
}

/** Returns generic items with every field we might want. */
export function parseRSS(xml) {
  const isAtom = /<feed[\s>]/i.test(xml) && !/<rss[\s>]/i.test(xml);
  const blocks = isAtom
    ? [...xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)].map(m => m[0])
    : [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map(m => m[0]);
  return blocks.map(b => {
    const link = isAtom ? (attr(b, 'link', 'href') || tag(b, 'link')) : (tag(b, 'link') || tag(b, 'guid'));
    const desc = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded') || tag(b, 'content');
    const img = attr(b, 'enclosure', 'url') || attr(b, 'media:content', 'url') || attr(b, 'media:thumbnail', 'url')
      || tag(b, 'livewhale:image') || (desc.match(/<img[^>]+src=["']([^"']+)/i) || [])[1] || '';
    return {
      title: tag(b, 'title'),
      link,
      description: desc,
      pubDate: tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'),
      categories: [...tags(b, 'category'), ...tags(b, 'livewhale:categories').flatMap(c => c.split('|'))].map(s => s.trim()).filter(Boolean),
      // LiveWhale / georss extensions (used by many university calendars)
      ends: tag(b, 'livewhale:ends'),
      allDay: tag(b, 'livewhale:all_day') === '1',
      location: tag(b, 'georss:featurename') || tag(b, 'livewhale:location'),
      point: tag(b, 'georss:point'),
      image: img.replace(/&amp;/g, '&'),
    };
  });
}
