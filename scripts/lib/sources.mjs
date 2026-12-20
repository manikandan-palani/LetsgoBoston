// One adapter per kind of feed. Each returns an array of raw events:
// { title, start, end, allDay, venue, address, zip, borough, lat, lon, url, image, desc, tags,
//   hintCats, priceMin, priceMax, price, free, kids }
import { parseICS, parseRSS } from './parsers.mjs';
import { normTime, toNyLocal, nowNy, addDays, sleep, cleanText } from './util.mjs';

import { CENTER } from './region.mjs';

const latLon = str => {
  const m = String(str || '').match(/(-?\d+\.\d+)\s*[, ]\s*(-?\d+\.\d+)/);
  return m ? { lat: +(+m[1]).toFixed(5), lon: +(+m[2]).toFixed(5) } : {};
};
const decode = s => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/* ---------------- Ticketmaster Discovery API ---------------- */

const TM_SKIP = /\b(parking|parking pass|premium seating|suite|vip package|upsell|add.?on|gift card|voucher|hotel package)\b/i;
const TM_SEG = { Music: 'music', Sports: 'sports', Film: 'film', 'Arts & Theatre': 'theater' };
const TM_GENRE = { Comedy: 'comedy', 'Fine Art': 'art', Family: 'kids', 'Children\'s Theatre': 'kids', Magic: 'theater', Dance: 'theater', Circus: 'kids' };

async function ticketmaster(src, ctx) {
  const key = process.env[src.keyEnv || 'TICKETMASTER_KEY'];
  if (!key) { ctx.log(`  ${src.id}: no ${src.keyEnv} set, skipping`); return []; }
  const out = [];
  const startDay = nowNy().slice(0, 10);
  const windowDays = src.windowDays || 2;
  const lat = src.lat ?? CENTER.lat, lon = src.lon ?? CENTER.lon, radius = src.radius || 70;
  for (let d = 0; d < ctx.daysAhead; d += windowDays) {
    const from = new Date(`${addDays(startDay, d)}T05:00:00Z`).toISOString().replace('.000', '');
    const to = new Date(`${addDays(startDay, Math.min(d + windowDays, ctx.daysAhead))}T05:00:00Z`).toISOString().replace('.000', '');
    for (let page = 0; page < 5; page++) {
      const url = `https://app.ticketmaster.com/discovery/v2/events.json?apikey=${key}&latlong=${lat},${lon}&radius=${radius}&unit=miles&size=199&page=${page}&sort=date,asc&locale=*&startDateTime=${from}&endDateTime=${to}`;
      const j = await ctx.fetchJson(url);
      for (const e of j?._embedded?.events || []) {
        if (TM_SKIP.test(e.name)) continue;
        const v = e._embedded?.venues?.[0] || {};
        const c = e.classifications?.[0] || {};
        const st = e.dates?.start || {};
        if (!st.localDate) continue;
        const img = (e.images || []).filter(i => i.ratio === '16_9' && i.width >= 500).sort((a, b) => a.width - b.width)[0] || e.images?.[0];
        const pr = e.priceRanges?.[0];
        out.push({
          title: e.name,
          start: `${st.localDate}T${(st.localTime || '00:00').slice(0, 5)}`,
          allDay: !st.localTime || st.noSpecificTime || st.timeTBA,
          venue: v.name,
          address: [v.address?.line1, v.city?.name, v.state?.stateCode, v.postalCode].filter(Boolean).join(', '),
          zip: v.postalCode,
          lat: v.location ? +(+v.location.latitude).toFixed(5) : undefined,
          lon: v.location ? +(+v.location.longitude).toFixed(5) : undefined,
          url: e.url,
          image: img?.url,
          desc: e.info || e.pleaseNote || [c.segment?.name, c.genre?.name, c.subGenre?.name].filter(n => n && n !== 'Undefined').join(' · '),
          tags: [c.segment?.name, c.genre?.name, c.subGenre?.name].filter(n => n && n !== 'Undefined'),
          hintCats: [TM_GENRE[c.genre?.name], TM_SEG[c.segment?.name], c.family ? 'kids' : null].filter(Boolean),
          priceMin: pr?.min, priceMax: pr?.max,
          kids: c.family || undefined,
        });
      }
      await sleep(260); // stay under 5 requests/second
      if (page + 1 >= (j?.page?.totalPages || 0)) break;
    }
  }
  return out;
}

/* ---------------- SeatGeek ---------------- */

const SG_TYPE = { concert: 'music', music_festival: 'music', comedy: 'comedy', theater: 'theater', broadway_tickets_national: 'theater', classical: 'music', family: 'kids', dance_performance_tour: 'theater', film: 'film' };

async function seatgeek(src, ctx) {
  const id = process.env[src.keyEnv || 'SEATGEEK_CLIENT_ID'];
  if (!id) { ctx.log(`  ${src.id}: no ${src.keyEnv} set, skipping`); return []; }
  const today = nowNy().slice(0, 10);
  const out = [];
  const lat = src.lat ?? CENTER.lat, lon = src.lon ?? CENTER.lon, radius = src.radius || 70;
  for (let page = 1; page <= 20; page++) {
    const url = `https://api.seatgeek.com/2/events?client_id=${id}&lat=${lat}&lon=${lon}&range=${radius}mi&per_page=100&page=${page}&sort=datetime_local.asc&datetime_local.gte=${today}&datetime_local.lt=${addDays(today, ctx.daysAhead)}`;
    const j = await ctx.fetchJson(url);
    for (const e of j.events || []) {
      const v = e.venue || {};
      out.push({
        title: e.title,
        start: normTime(e.datetime_local),
        allDay: e.time_tbd,
        venue: v.name,
        address: [v.address, v.extended_address].filter(Boolean).join(', '),
        zip: v.postal_code,
        lat: v.location?.lat, lon: v.location?.lon,
        url: e.url,
        image: e.performers?.[0]?.image,
        desc: (e.taxonomies || []).map(t => t.name.replace(/_/g, ' ')).join(' · '),
        tags: (e.taxonomies || []).map(t => t.name),
        hintCats: [SG_TYPE[e.type] || (e.taxonomies?.[0]?.name === 'sports' ? 'sports' : null)].filter(Boolean),
        priceMin: e.stats?.lowest_price ?? undefined, priceMax: e.stats?.highest_price ?? undefined,
      });
    }
    if (!j.events?.length || page * 100 >= (j.meta?.total || 0)) break;
    await sleep(300);
  }
  return out;
}

/* ---------------- RSS event calendars (LiveWhale etc.) ---------------- */

const AUDIENCE_PRIVATE = /^(students?|faculty|staff|alumni|members only|current students|employees)$/i;
const AUDIENCE_PUBLIC = /public|everyone|community|free/i;

async function rssEvents(src, ctx) {
  const items = parseRSS(await ctx.fetchText(src.url));
  return items.map(it => {
    if (src.publicOnly && it.categories.some(c => AUDIENCE_PRIVATE.test(c)) && !it.categories.some(c => AUDIENCE_PUBLIC.test(c))) return null;
    if (it.allDay && !it.location) return null; // academic deadlines etc.
    const start = it.pubDate ? toNyLocal(new Date(it.pubDate)) : null;
    // LiveWhale writes "Venue ADDRESS:street, city" into one field
    const [venue, addr = ''] = String(it.location || '').split(/\s*ADDRESS:\s*/i);
    return {
      title: it.title,
      start,
      end: it.ends ? (/^\d{4}-/.test(it.ends) ? normTime(it.ends) : toNyLocal(new Date(it.ends))) : null,
      allDay: it.allDay,
      venue: venue.trim() || addr.split(',')[0],
      address: addr.trim(),
      ...latLon(it.point),
      url: it.link,
      image: it.image,
      desc: it.description,
      tags: it.categories,
    };
  }).filter(Boolean);
}

/* ---------------- iCalendar feeds ---------------- */

async function ics(src, ctx) {
  const today = nowNy().slice(0, 10);
  return parseICS(await ctx.fetchText(src.url)).map(v => {
    const s = v.DTSTART?.t;
    if (!s) return null;
    let end = v.DTEND?.t || null;
    // An event running for days (e.g. a donation drive) shows from today, not from the past.
    const start = s.slice(0, 10) < today && end && end.slice(0, 10) >= today ? `${today}T${s.slice(11)}` : s;
    const loc = (v.LOCATION || '').replace(/\n/g, ', ').replace(/\s*-\s*$/, '').trim();
    if (src.venue && /virtual|online|zoom/i.test(loc)) return null;
    if (/^cancel/i.test(v.SUMMARY || '')) return null;
    return {
      title: v.SUMMARY,
      start, end,
      allDay: v.DTSTART.allDay,
      venue: src.venue ? [src.venue, loc && !loc.includes(src.venue) ? loc : ''].filter(Boolean).join(' · ').slice(0, 100) : loc.split(',')[0],
      address: src.venue ? src.address || loc : loc,
      url: v.URL || (v.DESCRIPTION?.match(/https?:\/\/\S+/) || [])[0],
      desc: v.DESCRIPTION,
      tags: v.CATEGORIES || [],
      ...latLon(v.GEO?.replace(';', ',')),
    };
  }).filter(Boolean);
}

/* ---------------- WordPress "The Events Calendar" REST API ---------------- */

async function tribe(src, ctx) {
  const today = nowNy().slice(0, 10);
  const out = [];
  for (let page = 1; page <= 6; page++) {
    const url = `${src.url.replace(/\/$/, '')}/wp-json/tribe/events/v1/events?per_page=50&page=${page}&start_date=${today}&end_date=${addDays(today, ctx.daysAhead)}`;
    let j;
    try { j = await ctx.fetchJson(url); } catch (e) {
      if (page > 1) break;
      // REST API turned off: the plugin's own iCal export of the list view still works on most sites.
      const base = src.url.replace(/\/$/, '');
      return ics({ ...src, url: src.icalUrl || `${base}${/\/(events?|calendar)[^/]*$/.test(base) ? '' : '/events'}/?ical=1&eventDisplay=list` }, ctx);
    }
    for (const e of j.events || []) {
      const v = Array.isArray(e.venue) ? {} : (e.venue || {});
      const cost = e.cost_details?.values?.map(Number).filter(n => !isNaN(n)) || [];
      out.push({
        title: e.title,
        start: normTime(e.start_date),
        end: normTime(e.end_date),
        allDay: !!e.all_day,
        venue: v.venue,
        // Only trust the state when it's one of ours: organizers often leave a wrong default ("Beverly, CA").
        address: [v.address, v.city, [/^(MA|RI|NH|Massachusetts|Rhode Island|New Hampshire)$/i.test(v.stateprovince || v.state || '') ? v.stateprovince || v.state : '', v.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '),
        zip: v.zip,
        lat: v.geo_lat ? +(+v.geo_lat).toFixed(5) : undefined,
        lon: v.geo_lng ? +(+v.geo_lng).toFixed(5) : undefined,
        url: e.url,
        image: e.image?.url,
        desc: e.excerpt || e.description,
        tags: [...(e.categories || []), ...(e.tags || [])].map(t => t.name),
        price: /free/i.test(e.cost || '') ? 'Free' : cleanText(e.cost || '', 30),
        priceMin: cost.length ? Math.min(...cost) : (/free/i.test(e.cost || '') ? 0 : undefined),
        priceMax: cost.length ? Math.max(...cost) : undefined,
      });
    }
    if (page >= (j.total_pages || 1)) break;
  }
  return out;
}

/* ---------------- Localist (used by many universities) ---------------- */

async function localist(src, ctx) {
  const out = [];
  const qs = new URLSearchParams(Object.entries(src.params || {}).filter(([, v]) => v));
  for (let page = 1; page <= 5; page++) {
    const j = await ctx.fetchJson(`${src.url.replace(/\/$/, '')}/api/2/events?days=${Math.min(ctx.daysAhead, 31)}&pp=100&page=${page}&${qs}`);
    for (const { event: e } of j.events || []) {
      for (const { event_instance: inst } of (e.event_instances || []).slice(0, 5)) {
        out.push({
          title: e.title,
          start: normTime(inst.start),
          end: normTime(inst.end),
          allDay: inst.all_day,
          venue: e.location_name,
          address: [e.address, e.geo?.city, e.geo?.zip].filter(Boolean).join(', '),
          zip: e.geo?.zip,
          lat: e.geo?.latitude ? +e.geo.latitude : undefined,
          lon: e.geo?.longitude ? +e.geo.longitude : undefined,
          url: e.localist_url || e.url,
          image: e.photo_url,
          desc: e.description_text,
          tags: (e.filters?.event_types || []).map(t => t.name),
          free: e.free || undefined,
          price: e.free ? 'Free' : cleanText(e.ticket_cost || '', 30),
        });
      }
    }
    if (page >= (j.page?.total || 1)) break;
  }
  return out;
}

// Campus calendars carry deadlines, trainings and away games. Keep only public things to do.
const CAMPUS_NOISE = /\b(orientation|info(rmation)? session|deadline|last day|application|semester|term (ends|begins)|university (designated )?holiday|holiday,|supervisors?|trainings?|zoom|webinar|linkedin learning|office hours|registration (opens|closes)|add\/drop|commencement rehearsal|faculty meeting|staff meeting|contract|mandatory|financial aid|reading day|exam|classes (begin|end)|no classes|students? only|cunyworks|professional development|sim lab|ta -|fall \d{4}|spring \d{4}|winter \d{4}|copilot|ms teams|adobe express|customer service|task force|dissertation|thesis defen[cs]e|defen[cs]e:|qualifying exam|phd defense|board of trustees|hr |benefits|payroll|canvas|workday|blackboard|religious observance|advent|holy day|study break|residence hall|move.in|move.out|worship service|mass in|bible study|minyan|shabbat services|grand rounds|journal club|lab meeting|staff appreciation|retirement party|due!|support group|ed tech|funding opportunit(y|ies)|proposals? due)\b/i;
const STUDENTS_ONLY = /\b(for (mit |harvard |bu |tufts |brown |uri |wpi )?(grad(uate)? |undergrad(uate)? |current |first.year |doctoral )?students|grad(uate)? students? (only|social|mixer)|undergrads? only|students? social|student org|club meeting|general (body )?meeting|finals week|reading period|iap opportunity)\b/i;
const SPORT = /\b(basketball|hockey|swimming|diving|wrestling|track|soccer|lacrosse|volleyball|squash|fencing|rowing|tennis|softball|baseball|football|skiing|gymnastics|rifle|sailing)\b/i;
const isAwayGame = t => SPORT.test(t) && /\s(at|@)\s+[A-Z]/.test(t);
export function campusFilter(ev) {
  if (!ev || CAMPUS_NOISE.test(ev.title || '') || STUDENTS_ONLY.test(ev.title || '') || isAwayGame(ev.title || '')) return null;
  // Holidays and reminders: all-day, no place (religious observances, "registration opens"…).
  if (ev.allDay && !String(ev.venue || '').trim() && !String(ev.address || '').trim()) return null;
  if (/^(online|virtual|zoom|tbd|tba)$/i.test((ev.venue || '').trim())) return null;
  // away games and trips: "Burlington, VT", "Hartford, CT" (outside the region)
  if (/,\s*(?!(MA|RI|NH)\b)[A-Z]{2}\b/.test(ev.venue || '')) return null;
  if (/\b(hartford|new haven|storrs|amherst|northampton|springfield|burlington, vt|orono|new york|washington,? dc|shanghai|abu dhabi|florence|paris|london|berlin|madrid|prague|sydney|tel aviv|talloires|dubai|singapore)\b/i.test(`${ev.venue || ''} ${ev.address || ''}`)) return null;
  if (/^event address \d/i.test(ev.venue || '')) { ev.venue = (ev.address || '').replace(/^event address \d+,?\s*/i, '').split(',')[0]; ev.address = (ev.address || '').replace(/^event address \d+,?\s*/i, ''); }
  return ev;
}

/* ---------------- BiblioCommons library events (Boston Public Library and others) ---------------- */

const LIB_PRIVATE = /\b(staff only|closed to the public|board meeting|trustees meeting|esl class registration|tax help appointment|by appointment)\b/i;
async function bibliocommons(src, ctx) {
  const today = nowNy().slice(0, 10);
  const until = addDays(today, ctx.daysAhead);
  const out = [];
  for (let page = 1; page <= 30; page++) {
    const j = await ctx.fetchJson(`https://gateway.bibliocommons.com/v2/libraries/${src.library}/events?limit=100&page=${page}&startDate=${today}&endDate=${until}`);
    const ent = j.entities || {};
    for (const id of j.events?.items || []) {
      const e = ent.events?.[id]; const d = e?.definition;
      if (!d || d.isCancelled || LIB_PRIVATE.test(d.title || '')) continue;
      const loc = ent.locations?.[d.branchLocationId] || ent.places?.[d.nonBranchLocationId] || {};
      const a = loc.address || {};
      const pt = loc.mapLocation?.centrePoint;
      const aud = (d.audienceIds || []).map(x => ent.eventAudiences?.[x]?.name).filter(Boolean);
      const types = (d.typeIds || []).map(x => ent.eventTypes?.[x]?.name).filter(Boolean);
      const kidsOnly = aud.length && aud.every(n => /child|teen|family|baby|toddler|tween/i.test(n));
      const branch = loc.name ? (src.branchPrefix && !/library/i.test(loc.name) ? `${src.branchPrefix} – ${loc.name}` : loc.name) : src.venue;
      out.push({
        title: d.title,
        start: normTime(d.start),
        end: normTime(d.end),
        allDay: !/T\d/.test(d.start || ''),
        venue: branch,
        address: [[a.number, a.street].filter(Boolean).join(' '), a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '),
        zip: a.zip,
        lat: pt?.lat ? +(+pt.lat).toFixed(5) : undefined,
        lon: pt?.lng ? +(+pt.lng).toFixed(5) : undefined,
        url: `https://${src.library}.bibliocommons.com/events/${id}`,
        desc: d.description,
        tags: [...types, ...aud],
        hintCats: [/story ?time|early literacy/i.test(types.join()) || kidsOnly ? 'kids' : null, /concert/i.test(types.join()) ? 'music' : null, /film/i.test(types.join()) ? 'film' : null].filter(Boolean),
        kids: kidsOnly || undefined,
        free: true,
      });
    }
    if (page >= (j.events?.pagination?.pages || 1)) break;
    await sleep(150);
  }
  return out;
}

/* ---------------- Trumba calendars (Harvard Gazette, Tufts…) ---------------- */

const TRUMBA_SKIP = /\b(deadlines? (&|and) reminders|religious observance|academic calendar)\b/i;
async function trumba(src, ctx) {
  const list = await ctx.fetchJson(`https://www.trumba.com/calendars/${src.calendar}.json`);
  const today = nowNy().slice(0, 10);
  const until = addDays(today, ctx.daysAhead);
  return list.map(e => {
    if (e.canceled || TRUMBA_SKIP.test(e.template || '') || /online|virtual/i.test(e.locationType || '') && !/in.person|hybrid/i.test(e.locationType || '')) return null;
    const start = normTime(e.startDateTime);
    if (!start || start.slice(0, 10) >= until) return null;
    const field = name => decode(e.customFields?.find(f => f.label === name)?.value || '');
    if (/^yes/i.test(field('Harvard Key Required'))) return null; // members only
    const lines = decode(e.location).split('\n').map(x => x.trim()).filter(Boolean);
    const mapQ = String(e.location || '').match(/maps\.google\.com\/\?q=([^"&]+)/)?.[1];
    const cost = field('Cost');
    const link = String(e.webLink || '').match(/href="([^"]+)"/)?.[1];
    return {
      title: decode(e.title),
      start,
      end: normTime(e.endDateTime),
      allDay: e.allDay,
      venue: lines[0] || src.venue,
      address: mapQ ? decodeURIComponent(mapQ.replace(/\+/g, ' ')) : lines.slice(1).join(', '),
      url: e.permaLinkUrl || link,
      image: e.detailImage?.url || e.eventImage?.url,
      desc: decode(e.description),
      tags: [field('Gazette Classification'), field('Event Type'), e.categoryCalendar].join(',').split(/\s*,\s*/).filter(Boolean),
      price: /^free/i.test(cost) ? 'Free' : cleanText(cost, 30),
      free: /^free/i.test(cost) || undefined,
    };
  }).filter(Boolean);
}

/* ---------------- LiveWhale JSON (Brown and others) ---------------- */

async function livewhale(src, ctx) {
  const list = await ctx.fetchJson(`${src.url.replace(/\/$/, '')}/live/json/events/max/800/start_date/today/end_date/+${ctx.daysAhead}%20days/`);
  return (Array.isArray(list) ? list : []).map(e => {
    if (e.is_canceled || e.is_online && !e.location) return null;
    const lat = +e.location_latitude, lon = +e.location_longitude;
    return {
      title: decode(e.title),
      start: e.date_iso ? normTime(e.date_iso.slice(0, 16)) : null,
      end: e.date2_iso ? normTime(e.date2_iso.slice(0, 16)) : null,
      allDay: !!e.is_all_day,
      venue: decode(e.location_title || e.location),
      address: decode(e.location),
      lat: lat ? +lat.toFixed(5) : undefined, lon: lon ? +lon.toFixed(5) : undefined,
      url: e.url,
      image: e.thumbnail,
      desc: decode(e.summary || e.description || ''),
      tags: [...(e.event_types || []), ...(e.tags || [])].map(t => typeof t === 'string' ? t : t?.title).filter(Boolean),
      price: /free/i.test(e.cost || '') ? 'Free' : cleanText(decode(e.cost || ''), 30),
      free: /^\s*free/i.test(e.cost || '') || undefined,
    };
  }).filter(Boolean);
}

/* ---------------- City of Boston calendar (boston.gov RSS) ---------------- */

const CIVIC_NOISE = /\b(by phone|consultations?|enrollment assistance|de-escalation|training|clinic hours|abutters?|public meeting|community meeting|hearing|office hours|zoning|board of appeal|commission meeting|advisory (council|committee|group)|task force|working group|listening session|info(rmation)? session|webinar|virtual|budget|article 80|impact advisory|ballot|election|council meeting|planning (meeting|workshop))\b/i;
async function bostonGov(src, ctx) {
  const items = [];
  for (let page = 0; page < (src.pages || 4); page++) {
    const xml = await ctx.fetchText(`https://www.boston.gov/rss/events${page ? `?page=${page}` : ''}`);
    const chunk = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => m[1]);
    if (!chunk.length) break;
    items.push(...chunk);
  }
  return items.map(it => {
    const tag = n => decode((it.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)) || [])[1] || '');
    const title = tag('title');
    const raw = (it.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '';
    const html = raw.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    if (CIVIC_NOISE.test(title) || /address-line1">\s*VIRTUAL/i.test(html)) return null;
    // boston.gov writes local wall-clock time with a "Z" on the end: read it as local time.
    const times = [...html.matchAll(/<time datetime="(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/g)].map(m => m[1]);
    if (!times.length) return null;
    const span = cls => decode((html.match(new RegExp(`class="${cls}"[^>]*>([^<]*)<`)) || [])[1] || '');
    const body = decode(html.replace(/[\s\S]*?<\/p>\s*<p>(?!<b>)/, '')).replace(/\s+/g, ' ');
    return {
      title,
      start: times[0], end: times[1] && times[1] > times[0] ? times[1] : null,
      venue: span('organization') || span('address-line1'),
      address: [span('address-line1'), span('address-line2'), span('locality'), span('postal-code')].filter(Boolean).join(', '),
      zip: span('postal-code'),
      url: tag('link'),
      desc: body,
      free: /\bfree\b/i.test(body) || undefined,
    };
  }).filter(Boolean);
}

/* ---------------- CivicPlus town calendars (Calendar.aspx RSS) ---------------- */

const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const TOWN_NOISE = /^\*|\b(cancell?ed|postponed|committee|subcommittee|board of|aldermen|selectboard|select board|selectmen|council|commission|hearing|budget|offices? closed|closed for|trash|recycling pickup|aa meeting|tutoring|driving school|rental|private|month of|calendar|retirement board|holiday hours|offices? close|transfer station|closed)\b|^(christmas|new year'?s day|thanksgiving|memorial day|labor day|veterans day|independence day|juneteenth|martin luther king.*|presidents'? day)$/i;
function cpDate(str) {
  const m = String(str || '').match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  return m && MONTHS[m[1].toLowerCase()] ? `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}
function cpTime(str) {
  const m = String(str || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);
  if (!m) return null;
  let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}
async function civicplus(src, ctx) {
  const town = String(src.address || '').split(',')[0].trim() || 'zzz';
  const xml = await ctx.fetchText(`${src.url.replace(/\/$/, '')}/RSSFeed.aspx?ModID=58&CID=${src.cid || 'All-calendar.xml'}`);
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const tag = n => decode((it.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)) || [])[1] || '').trim();
    const title = tag('title');
    if (!title || TOWN_NOISE.test(title) || CIVIC_NOISE.test(title)) return null;
    const dates = tag('calendarEvent:EventDates').split(/\s+-\s+/);
    const d0 = cpDate(dates[0]); const d1 = cpDate(dates[1]) || d0;
    if (!d0) return null;
    const [t0, t1] = tag('calendarEvent:EventTimes').split(/\s+-\s+/).map(cpTime);
    // "15 Loudon RoadConcord, NH 03301": CivicPlus drops the line break between street and town.
    const loc = tag('calendarEvent:Location').replace(/\s+/g, ' ').replace(/([a-z.)])([A-Z][A-Za-z .]+,\s*[A-Z]{2}\s*\d{5})/, '$1, $2');
    return {
      title,
      start: `${d0}T${t0 || '00:00'}`,
      end: t1 ? `${d1}T${t1}` : d1 !== d0 ? `${d1}T23:59` : null,
      allDay: !t0,
      venue: loc.replace(new RegExp(`[\\s,]*${town}\\s*,\\s*[A-Z]{2}\\b.*$`, 'i'), '').trim() || src.venue || town,
      address: loc || src.address,
      url: tag('link'),
      desc: '',
      free: /\bfree\b/i.test(title) || undefined,
    };
  }).filter(Boolean);
}

/* ---------------- Museums, nature groups and city calendars with no feed (their own public listings) ---------------- */

const strip = h => decode(String(h || '')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const MON3 = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const two = n => String(n).padStart(2, '0');
/** "6:30pm", "11 AM", "5:45" (+ am/pm hint) -> "HH:MM" */
function clock(t, hint = '') {
  const m = String(t || '').match(/(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?/i);
  if (!m) return null;
  let h = +m[1] % 12; const ap = (m[3] || hint).toLowerCase();
  if (ap === 'p') h += 12;
  return `${two(h)}:${m[2] || '00'}`;
}
/** "Thursday, January 21, 2027" / "Sat, Dec 19" -> "YYYY-MM-DD" (year guessed when missing) */
function dayOf(str) {
  const m = String(str || '').match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?/);
  if (!m) return null;
  const mo = MON3[m[1].slice(0, 4).toLowerCase()] || MON3[m[1].slice(0, 3).toLowerCase()];
  if (!mo) return null;
  const today = nowNy().slice(0, 10);
  let y = m[3] ? +m[3] : +today.slice(0, 4);
  if (!m[3] && `${y}-${two(mo)}` < today.slice(0, 7) && +today.slice(5, 7) - mo > 2) y += 1;
  return `${y}-${two(mo)}-${two(m[2])}`;
}
/** "6:00 pm–8:00 pm", "5:45 – 7:15 pm", "6:30-8:30pm" -> [start, end] */
function timeRange(str) {
  const parts = String(str || '').split(/\s*[–—-]\s*|\s+to\s+/i);
  const hint = (String(str).match(/([ap])\.?m\.?\s*$/i) || [])[1] || '';
  const a = clock(parts[0], /[ap]\.?m/i.test(parts[0]) ? '' : hint), b = parts[1] ? clock(parts[1], hint) : null;
  return [a, b];
}

// Mass Audubon: sanctuary programs statewide, newest first, 9 per page.
async function massAudubon(src, ctx) {
  const until = addDays(nowNy().slice(0, 10), ctx.daysAhead);
  const out = [];
  for (let page = 1; page <= (src.maxPages || 30); page++) {
    const html = await ctx.fetchText(`https://www.massaudubon.org/programs${page > 1 ? `?page=${page}` : ''}`);
    const cards = html.split('<article class="event-card"').slice(1);
    if (!cards.length) break;
    let last = '';
    for (const c of cards) {
      const when = (c.match(/data-next_meeting="([^"]+)"/) || [])[1];
      if (!when) continue;
      last = when.slice(0, 10);
      const href = (c.match(/href="(\/programs\/[^"]+)"/) || [])[1];
      const place = (c.match(/event-card__content__place"([^>]*)>([\s\S]*?)<\/li>/) || []);
      const lat = +((place[1] || '').match(/data-latitude="([-\d.]+)"/) || [])[1], lon = +((place[1] || '').match(/data-longitude="([-\d.]+)"/) || [])[1];
      const time = strip((c.match(/event-card__content__date">([\s\S]*?)<\/li>/) || [])[1]);
      const [, t1] = timeRange(time.replace(/^.*?\d{1,2}\s+(?=\d{1,2}(:\d\d)?\s*[-–])/, ''));
      const ages = strip((c.match(/event-card__content__ages">([\s\S]*?)<\/div>/) || [])[1]);
      const prices = [...c.matchAll(/class="price">\s*\$?([\d.]+|Free)/gi)].map(m => m[1]);
      const nums = prices.map(Number).filter(n => !isNaN(n));
      out.push({
        title: strip((c.match(/event-card__content__title">([\s\S]*?)<\/h4>/) || [])[1]),
        start: when.slice(0, 16).replace(' ', 'T'),
        end: t1 ? `${when.slice(0, 10)}T${t1}` : null,
        venue: strip(place[2]).replace(/,\s*$/, ''),
        lat: lat || undefined, lon: lon || undefined,
        url: href ? `https://www.massaudubon.org${href}` : 'https://www.massaudubon.org/programs',
        desc: [ages, /waitlist/i.test(c) ? 'Waitlist only' : ''].filter(Boolean).join(' · '),
        tags: ['Nature', ages],
        hintCats: ['outdoors', /famil|child|kid|preschool/i.test(ages) ? 'kids' : null].filter(Boolean),
        priceMin: prices.some(p => /free/i.test(p)) ? 0 : nums.length ? Math.min(...nums) : undefined,
        priceMax: nums.length ? Math.max(...nums) : undefined,
      });
    }
    if (last && last > until) break;
    await sleep(400);
  }
  return out;
}

// City of Somerville: Drupal calendar list, 20 per page, in date order.
async function somerville(src, ctx) {
  const until = addDays(nowNy().slice(0, 10), ctx.daysAhead);
  const out = [];
  for (let page = 0; page < (src.maxPages || 15); page++) {
    const html = await ctx.fetchText(`https://www.somervillema.gov/calendar${page ? `?page=${page}` : ''}`);
    const rows = html.split('<div class="views-row">').slice(1);
    if (!rows.length) break;
    let last = '';
    for (const r of rows) {
      const a = r.match(/<a href="(\/events\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      const times = [...r.matchAll(/<time\s+datetime="([^"]+)"/g)].map(m => toNyLocal(new Date(m[1])));
      if (!a || !times.length) continue;
      last = times[0].slice(0, 10);
      const title = strip(a[2]);
      if (CIVIC_NOISE.test(title) || TOWN_NOISE.test(title) || /^holiday\b|^(christmas|new year'?s) eve$|\bmeeting\b|\bhearing\b/i.test(title)) continue;
      const desc = strip((r.match(/views-field-body">([\s\S]*?)<\/div><\/div>/) || [])[1]);
      out.push({ title, start: times[0], end: times[1] && times[1] > times[0] ? times[1] : null, url: `https://www.somervillema.gov${a[1]}`, desc, venue: /council on aging/i.test(title) ? 'Somerville Council on Aging' : 'Somerville', address: 'Somerville, MA', free: /\bfree\b/i.test(desc) || undefined });
    }
    if (last && last > until) break;
    await sleep(300);
  }
  return out;
}

// City of Cambridge: one page per week.
async function cambridge(src, ctx) {
  const today = nowNy().slice(0, 10);
  const out = [];
  for (let w = 0; w < Math.ceil(ctx.daysAhead / 7); w++) {
    const d = addDays(today, w * 7).replace(/-/g, '');
    const html = await ctx.fetchText(`https://www.cambridgema.gov/citycalendar?view=Week&start=${d}T000000&page=1&resultsperpage=300`);
    for (const li of html.split('<li class="eventItem">').slice(1)) {
      const dt = (li.match(/<time datetime="(\d{4}-\d{2}-\d{2})[ T]/) || [])[1];
      const tm = clock(strip((li.match(/<time[^>]*>([\s\S]*?)<\/time>/) || [])[1]));
      const a = li.match(/href="(\/citycalendar\/view\.aspx\?guid=[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      if (!dt || !a) continue;
      const title = strip(a[2]);
      if (CIVIC_NOISE.test(title) || TOWN_NOISE.test(title)) continue;
      const loc = strip((li.match(/<em class="location">([\s\S]*?)<\/em>/) || [])[1]);
      const desc = strip((li.match(/<p>([\s\S]*?)<\/p>/) || [])[1]);
      out.push({ title, start: `${dt}T${tm || '00:00'}`, allDay: !tm, venue: loc.replace(/\s+\d+\s+[\w .]+(Cambridge|Boston|Somerville),?\s*MA\s*\d{5}$/i, '').slice(0, 90) || 'Cambridge', address: loc, url: `https://www.cambridgema.gov${a[1].replace(/&amp;/g, '&')}`, desc, free: /\bfree\b/i.test(desc) || undefined });
    }
    await sleep(300);
  }
  return out;
}

// Museum of Fine Arts: program pages (music, film, talks, family…).
async function mfa(src, ctx) {
  const out = [];
  for (const section of src.sections || ['music', 'film', 'gallery-tours-and-talks', 'community-programs', 'special-event']) {
    let html;
    try { html = await ctx.fetchText(`https://www.mfa.org/programs/${section}`); } catch { continue; }
    for (const w of html.split('<div class="well">').slice(1)) {
      const a = w.match(/<h3[^>]*>\s*<a href="([^"]+)">([\s\S]*?)<\/a>/);
      const range = (w.match(/date-display-range">([\s\S]*?)<\/span>/) || w.match(/date-display-single">([\s\S]*?)<\/span>/) || [])[1];
      if (!a || !range) continue;
      const [dayPart, timePart = ''] = range.split(/<br\s*\/?>/i).map(strip);
      const day = dayOf(dayPart);
      if (!day) continue;
      const [t0, t1] = timeRange(timePart);
      const desc = strip((w.match(/<\/div>\s*<p>([\s\S]*?)<\/p>/) || [])[1]);
      out.push({
        title: strip(a[2]), start: `${day}T${t0 || '00:00'}`, end: t1 ? `${day}T${t1}` : null, allDay: !t0,
        venue: 'Museum of Fine Arts, Boston', address: '465 Huntington Ave, Boston, MA 02115',
        url: `https://www.mfa.org${a[1]}`, desc, tags: [strip((w.match(/col-lg-8">\s*([^<]+)</) || [])[1]), section],
        free: /\bfree\b/i.test(desc) || undefined,
      });
    }
    await sleep(300);
  }
  return out;
}

// ICA Boston: calendar teasers ("Sat, Dec 19, 11 AM"), one card per showtime.
async function ica(src, ctx) {
  const html = await ctx.fetchText('https://www.icaboston.org/calendar/');
  const out = [];
  for (const t of html.split('node-event view-mode').slice(1)) {
    const a = t.match(/<h3 class="teaser-title">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!a) continue;
    const types = [...t.split('field-name-title')[0].matchAll(/rel="tag">([^<]+)</g)].map(m => strip(m[1]));
    for (const m of [...t.matchAll(/event-date-display">([\s\S]*?)<\/div>/g)].slice(0, 6)) {
      const txt = strip(m[1]);
      const day = dayOf(txt.replace(/^[A-Za-z]+,\s*/, ''));
      if (!day) continue;
      const [tm, tEnd] = timeRange((txt.match(/,\s*(\d{1,2}(?::\d\d)?\s*(?:[AP]M)?\s*(?:[–-]\s*\d{1,2}(?::\d\d)?\s*)?[AP]M)\s*$/i) || [])[1] || '');
      out.push({ title: strip(a[2]), start: `${day}T${tm || '00:00'}`, end: tEnd ? `${day}T${tEnd}` : null, allDay: !tm, venue: 'ICA Boston', address: '25 Harbor Shore Dr, Boston, MA 02210', url: a[1], tags: types, hintCats: types.some(x => /kids|family/i.test(x)) ? ['kids'] : [] });
    }
  }
  return out;
}

// Museum of Science: the events list the museum's own page loads.
async function mos(src, ctx) {
  const results = [];
  for (let page = 0; page < 6; page++) { // the API serves at most 18 per page
    const j = await ctx.fetchJson(`https://www.mos.org/api/v1/event-listing/event_detail/96+101/all/all/all/all?items_per_page=18&sort_by=date_asc&page=${page}`);
    results.push(...(j.results || []));
    if ((j.results || []).length < 18) break;
  }
  const out = [];
  for (const { event_listing: h } of results) {
    const href = (h.match(/href="(\/[^"]+)"/) || [])[1];
    const bits = strip(h.replace(/<[^>]+>/g, '|')).split('|').map(x => x.trim()).filter(Boolean).filter(x => x !== 'Image');
    const di = bits.findIndex(x => dayOf(x) && /\d{4}|day,/.test(x));
    if (di < 0) continue;
    const day = dayOf(bits[di]);
    const [t0, t1] = /\d{1,2}(:\d\d)?\s*(–|-)|[ap]m/i.test(bits[di + 1] || '') ? timeRange(bits[di + 1]) : timeRange((bits[di].split(' at ')[1]) || '');
    let title = bits[di + (t0 ? 2 : 1)];
    if (title && title.length > 100 && href) title = href.split('/').pop().replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
    if (!day || !title) continue;
    out.push({ title, start: `${day}T${t0 || '00:00'}`, end: t1 ? `${day}T${t1}` : null, allDay: !t0, venue: 'Museum of Science', address: '1 Science Park, Boston, MA 02114', url: href ? `https://www.mos.org${href}` : 'https://www.mos.org/events', desc: bits[di + (t0 ? 3 : 2)] || '', tags: [bits[di - 1] || 'Event'] });
  }
  return out;
}

// College athletics (SIDEARM sites publish one calendar file for all sports). Home games only.
async function sidearm(src, ctx) {
  const today = nowNy().slice(0, 10);
  const until = addDays(today, ctx.daysAhead);
  const raw = parseICS(await ctx.fetchText(`${src.url.replace(/\/$/, '')}/calendar.ashx/calendar.ics`));
  const out = [];
  for (const v of raw) {
    const start = v.DTSTART?.t;
    let title = String(v.SUMMARY || '').replace(/^\[[A-Z]+\]\s*/, '').trim();
    if (!start || start.slice(0, 10) < today || start.slice(0, 10) > until) continue;
    if (!/\svs\.?\s/i.test(title) || /\s(at|@)\s/.test(title)) continue; // away games and tournaments elsewhere
    if (src.school) title = title.replace(src.school, src.short || src.school);
    title = title.replace(/\s+/g, ' ');
    const loc = String(v.LOCATION || '').replace(/\s*[|/\n]\s*/g, ', ').trim();
    const lm = loc.replace(/,\s*Mass\.?(?=,|$)/, ', MA').replace(/,\s*R\.\s?I\.?(?=,|$)/, ', RI').replace(/,\s*N\.\s?H\.?(?=,|$)/, ', NH').match(/^(.+?,\s*[A-Z]{2})\b,?\s*(.*)$/);
    const place = lm ? lm[1] : loc, hall = lm ? lm[2] : '';
    if (/,\s*(?!MA\b|RI\b|NH\b)[A-Z]{2}\b/.test(place || '')) continue; // neutral site out of the region
    out.push({
      title, start, end: v.DTEND?.t || null, allDay: v.DTSTART.allDay,
      venue: hall || src.venue || place || '', address: place || '',
      url: v.URL || src.url, desc: '', tags: ['College sports'], hintCats: ['sports'],
      free: src.free,
    });
  }
  return out;
}

// Boston food truck schedule (City of Boston open data, public domain). Weekly slots, shown for the next week.
const WEEKDAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
async function bostonFoodTrucks(src, ctx) {
  const j = await ctx.fetchJson(`https://data.boston.gov/api/3/action/datastore_search?resource_id=${src.resource}&limit=1000`);
  const today = nowNy().slice(0, 10);
  const dow0 = new Date(`${today}T12:00:00Z`).getUTCDay();
  const out = [];
  for (const r of j.result?.records || []) {
    const wd = WEEKDAY.indexOf(String(r.Day || '').trim().toLowerCase());
    if (wd < 0 || !r.Truck) continue;
    const [t0, t1] = timeRange(r.Hours || '');
    for (let k = 0; k < (src.days || 7); k++) {
      if ((dow0 + k) % 7 !== wd) continue;
      const day = addDays(today, k);
      out.push({
        title: `${String(r.Truck).trim()} food truck`,
        start: `${day}T${t0 || (r.Time === 'Dinner' ? '17:00' : '11:00')}`,
        end: t1 ? `${day}T${t1}` : null,
        venue: String(r.Location || '').trim(), address: `${r.Pinpoint ? r.Pinpoint + ', ' : ''}Boston, MA`,
        lat: +r.y || undefined, lon: +r.x || undefined,
        url: r.Link || 'https://www.boston.gov/departments/small-business-development/city-boston-food-trucks-schedule',
        desc: `${r.Time || ''} · ${r.Hours || ''}${r.Notes ? ' · ' + r.Notes : ''}`.replace(/^ · /, ''),
        tags: ['Food truck'], hintCats: ['food'],
      });
    }
  }
  return out;
}

// Library calendars hosted by Assabet Interactive (Framingham, Waltham, Medford, Malden…): month pages.
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
async function assabet(src, ctx) {
  const today = nowNy().slice(0, 10);
  const until = addDays(today, ctx.daysAhead);
  const out = [];
  for (let k = 0; k < 2; k++) {
    const d = new Date(`${today.slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + k);
    const y = d.getUTCFullYear(), mo = d.getUTCMonth();
    let html;
    try { html = await ctx.fetchText(`${src.url.replace(/\/$/, '')}/calendar/${y}-${MONTH_NAMES[mo]}/`); } catch (e) { if (k) break; throw e; }
    for (const ev of html.split('<div class="listing-event ').slice(1)) {
      const dayTxt = strip((ev.match(/class="event-day">([\s\S]*?)<\/span>/) || [])[1]);
      const dm = dayTxt.match(/([A-Za-z]+)\s+(\d{1,2})/);
      const mIdx = dm ? MONTH_NAMES.indexOf(dm[1].toLowerCase()) : -1;
      if (mIdx < 0) continue;
      const yr = mIdx < mo - 6 ? y + 1 : y;
      const day = `${yr}-${two(mIdx + 1)}-${two(dm[2])}`;
      if (day < today || day > until) continue;
      const timeTxt = strip(((ev.match(/class="event-time">([\s\S]*?)<\/span>/) || [])[1] || '').replace(/&[mn]dash;|—|–/g, '-'));
      const [t0, t1] = /all day/i.test(timeTxt) ? [] : timeRange(timeTxt);
      const a = ev.match(/<h3><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      if (!a) continue;
      const room = strip((ev.match(/event-location-location">([\s\S]*?)<\/span>/) || [])[1]);
      const branch = strip((ev.match(/event-location-branch">([\s\S]*?)<\/span>/) || [])[1]);
      const addr = strip((ev.match(/event-location-address">([\s\S]*?)<\/span>/) || [])[1]).replace(/,\s*(\d{5})$/, ' $1');
      const cats = [...(ev.slice(0, 400).matchAll(/category-([a-z0-9-]+)/g))].map(m => m[1]);
      if (/virtual|online|zoom/i.test(room + ' ' + branch) || /^(closed|library closed|cancel)/i.test(strip(a[2]))) continue;
      out.push({
        title: strip(a[2]), start: `${day}T${t0 || '00:00'}`, end: t1 ? `${day}T${t1}` : null, allDay: !t0,
        venue: [branch || src.venue, room].filter(Boolean).join(' · ') || src.venue,
        address: addr || src.address, url: a[1],
        desc: strip((ev.match(/event-description-excerpt">([\s\S]*?)<\/div>/) || [])[1]).replace(/Learn More$/, ''),
        tags: cats, hintCats: cats.some(c => /child|kid|famil|baby|toddler/.test(c)) ? ['kids'] : [],
        free: true,
      });
    }
    await sleep(300);
  }
  return out;
}

export const EVENT_ADAPTERS = { assabet, 'boston-foodtrucks': bostonFoodTrucks, sidearm, 'mass-audubon': massAudubon, somerville, cambridge, mfa, ica, mos, civicplus,  ticketmaster, seatgeek, 'rss-events': rssEvents, ics, tribe, localist, bibliocommons, trumba, livewhale, 'boston-gov': bostonGov };

/* ---------------- Editorial headlines (title + link only) ---------------- */

const EVENTY = /\b(things to do|this weekend|weekend|events|festivals?|concerts?|shows?|markets?|holiday lights|exhibits?|exhibitions?|parades?|fairs?|museums?|live music|food|art|guide|best|where to|tickets|lineup|pop.?ups?|comedy|film|theaters?|broadway|free)\b/i;
const NEWSY_BAD = /\b(dead|killed|murder|shooting|stabbed|police|arrest|charged|crash|fire|lawsuit|sued|indicted|court|council|mayor|budget|cuts?|strike|layoffs?)\b/i;

export async function news(src, ctx) {
  const items = parseRSS(await ctx.fetchText(src.url));
  const weekAgo = Date.now() - 8 * 864e5;
  return items
    .filter(it => it.title && it.link && EVENTY.test(it.title) && !NEWSY_BAD.test(it.title))
    .map(it => ({ title: cleanText(it.title, 120), url: it.link, date: it.pubDate ? new Date(it.pubDate).toISOString() : null, source: src.name, image: it.image || '' }))
    .filter(it => !it.date || Date.parse(it.date) > weekAgo)
    .slice(0, 6);
}
