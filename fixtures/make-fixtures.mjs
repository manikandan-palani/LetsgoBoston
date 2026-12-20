// Offline sample responses, shaped exactly like each real API, so `npm run build:demo`
// exercises every adapter without the internet. Dates are generated relative to today.
// The events are made-up examples for previewing the design, not real listings.
import { nowNy, addDays } from '../scripts/lib/util.mjs';

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const pad = n => String(n).padStart(2, '0');
const today = nowNy().slice(0, 10);
const day = n => addDays(today, n);

/* ---------- Ticketmaster ---------- */

const VENUES = [
  ['TD Garden', '100 Legends Way', 'Boston', 'MA', '02114', 42.3662, -71.0621],
  ['House of Blues Boston', '15 Lansdowne St', 'Boston', 'MA', '02215', 42.3474, -71.0956],
  ['The Sinclair', '52 Church St', 'Cambridge', 'MA', '02138', 42.3747, -71.1211],
  ['Paradise Rock Club', '967 Commonwealth Ave', 'Boston', 'MA', '02215', 42.3519, -71.1196],
  ['The Wilbur', '246 Tremont St', 'Boston', 'MA', '02116', 42.3508, -71.0647],
  ['DCU Center', '50 Foster St', 'Worcester', 'MA', '01608', 42.2667, -71.8001],
  ['The Music Hall', '28 Chestnut St', 'Portsmouth', 'NH', '03801', 43.0756, -70.7598],
  ['Providence Performing Arts Center', '220 Weybosset St', 'Providence', 'RI', '02903', 41.8208, -71.4148],
  ['Lynn Auditorium', '3 City Hall Sq', 'Lynn', 'MA', '01901', 42.4637, -70.9454],
  ['Gillette Stadium', '1 Patriot Pl', 'Foxborough', 'MA', '02035', 42.0909, -71.2643],
  ['Zeiterion Performing Arts Center', '684 Purchase St', 'New Bedford', 'MA', '02740', 41.6347, -70.9277],
];
const ACTS = [
  ['Boston Celtics vs. Miami Heat', 'Sports', 'Basketball'], ['Boston Bruins vs. Montreal Canadiens', 'Sports', 'Hockey'],
  ['The Velvet Hours', 'Music', 'Rock'], ['Jazz Night: The Blue Line Trio', 'Music', 'Jazz'], ['DJ Harborlights', 'Music', 'Dance/Electronic'],
  ['Stand-Up Showcase: Late Set', 'Arts & Theatre', 'Comedy'], ['The Nutcracker', 'Arts & Theatre', 'Dance'],
  ['Family Magic Spectacular', 'Family', "Children's Theatre"], ['Symphony Under Glass', 'Music', 'Classical'],
];

function tmPage(url) {
  const events = [];
  const from = new URL(url).searchParams.get('startDateTime').slice(0, 10);
  for (let d = 0; d < 14; d++) for (let k = 0; k < 6; k++) {
    if (day(d) < from || day(d) >= addDays(from, 2)) continue;
    const [name, seg, genre] = pick(ACTS);
    const [vn, addr, city, st, zip, lat, lon] = pick(VENUES);
    const min = rnd() < 0.15 ? 0 : 25 + Math.floor(rnd() * 120);
    events.push({
      name, url: 'https://www.ticketmaster.com/', images: [],
      dates: { start: { localDate: day(d), localTime: `${pad(18 + Math.floor(rnd() * 4))}:${pick(['00', '30'])}:00` } },
      classifications: [{ segment: { name: seg === 'Family' ? 'Miscellaneous' : seg }, genre: { name: genre }, family: seg === 'Family' }],
      priceRanges: [{ min, max: min + 80 }],
      _embedded: { venues: [{ name: vn, postalCode: zip, city: { name: city }, state: { stateCode: st }, address: { line1: addr }, location: { latitude: String(lat), longitude: String(lon) } }] },
    });
  }
  if (from !== today) return { _embedded: { events }, page: { totalPages: 1 } };
  events.push({ name: 'Parking: Celtics vs. Knicks', url: 'https://www.ticketmaster.com/', dates: { start: { localDate: day(1), localTime: '19:30:00' } }, _embedded: { venues: [{ name: 'TD Garden Garage', postalCode: '02114' }] } });
  events.push({ name: 'Out of town show', url: 'https://www.ticketmaster.com/', dates: { start: { localDate: day(2), localTime: '20:00:00' } }, _embedded: { venues: [{ name: 'XL Center', postalCode: '06103', location: { latitude: '41.7681', longitude: '-72.6764' } }] } });
  return { _embedded: { events }, page: { totalPages: 1 } };
}

/* ---------- Boston Public Library (BiblioCommons) ---------- */

function bplPage() {
  const branches = {
    3: ['Central Library in Copley Square', '700', 'Boylston Street', '02116', 42.3494, -71.0788],
    23: ['Faneuil', '419', 'Faneuil Street', '02135', 42.3512, -71.1678],
    11: ['Jamaica Plain', '30', 'South Street', '02130', 42.3085, -71.1143],
    15: ['Codman Square', '690', 'Washington Street', '02124', 42.2885, -71.0712],
  };
  const titles = [['All Ages Story Time', 'Story Time', 'Children (Birth-Age 5)'], ['Lego Club', 'Games / Gaming', 'Children (Ages 6-12)'], ['Friday Film: Classic Noir', 'Film', 'All Adults'], ['Chess for Everyone', 'Games / Gaming', 'All Adults'], ['Winter Concert: String Quartet', 'Concerts', 'All Adults'], ['Tai Chi for Beginners', 'Workshops & Classes', 'All Adults']];
  const events = {}, items = [];
  for (let d = 0; d < 14; d++) for (let k = 0; k < 3; k++) {
    const [t, type, aud] = pick(titles); const b = pick(Object.keys(branches)); const id = `bpl${d}${k}`;
    items.push(id);
    events[id] = { id, definition: { start: `${day(d)}T${pad(10 + k * 3)}:00`, end: `${day(d)}T${pad(11 + k * 3)}:00`, title: t, description: `<p>${t} at the library. Free, all are welcome.</p>`, branchLocationId: b, audienceIds: [aud], typeIds: [type], isCancelled: false } };
  }
  const locations = Object.fromEntries(Object.entries(branches).map(([id, [name, number, street, zip, lat, lng]]) => [id, { id, name, address: { number, street, city: 'Boston', state: 'MA', zip }, mapLocation: { centrePoint: { lat, lng } } }]));
  const named = list => Object.fromEntries(list.map(n => [n, { id: n, name: n }]));
  return { events: { items, pagination: { pages: 1 } }, entities: { events, locations, eventAudiences: named(titles.map(t => t[2])), eventTypes: named(titles.map(t => t[1])) } };
}

/* ---------- Harvard Gazette (Trumba) ---------- */

function trumbaList() {
  const list = [];
  const talks = [['Public Lecture: Whales of the Gulf of Maine', 'Harvard Museum of Natural History<br />26 Oxford St.<br />Cambridge', 'Free'], ['Organ Recital at Memorial Church', 'Memorial Church<br />1 Harvard Yard<br />Cambridge', 'Free and open to the public'], ['Film Screening: Boston on Screen', 'Harvard Film Archive<br />24 Quincy St.<br />Cambridge', '$12']];
  for (let d = 0; d < 12; d += 2) {
    const [t, loc, cost] = pick(talks);
    list.push({ eventID: 1000 + d, template: 'Harvard Gazette Event', title: t, description: `${t}. Everyone welcome.`, locationType: 'In-Person', location: loc, startDateTime: `${day(d)}T18:00:00`, endDateTime: `${day(d)}T19:30:00`, allDay: false, canceled: false, permaLinkUrl: 'https://news.harvard.edu/gazette/harvard-events/', customFields: [{ label: 'Gazette Classification', value: 'Lectures' }, { label: 'Cost', value: cost }, { label: 'Harvard Key Required', value: 'No' }] });
  }
  list.push({ eventID: 9, template: 'Harvard Gazette Event', title: 'Faculty-only Workshop', locationType: 'In-Person', location: 'Smith Center', startDateTime: `${day(1)}T10:00:00`, endDateTime: `${day(1)}T11:00:00`, customFields: [{ label: 'Harvard Key Required', value: 'Yes' }] });
  return list;
}

/* ---------- MIT (Localist) ---------- */

function localistPage() {
  const titles = ['IAP: Build a Kite', 'MIT Museum After Dark', 'Public Talk: Robots in the Kitchen', 'Students-only Study Break'];
  const events = [];
  for (let d = 0; d < 10; d++) {
    const t = pick(titles);
    events.push({ event: { title: t, location_name: 'Building 10', address: '77 Massachusetts Ave', geo: { city: 'Cambridge', zip: '02139', latitude: '42.3594', longitude: '-71.0928' }, localist_url: 'https://calendar.mit.edu/', description_text: `${t}. Open to the public.`, free: rnd() < 0.7, event_instances: [{ event_instance: { start: `${day(d)}T17:00:00-05:00`, end: `${day(d)}T18:30:00-05:00`, all_day: false } }], filters: { event_types: [{ name: 'Lecture' }] } } });
  }
  return { events, page: { total: 1 } };
}

/* ---------- WordPress "The Events Calendar" sites ---------- */

function tribeJson(host) {
  const events = [];
  const north = host.includes('northofboston');
  const titles = north
    ? ['Holiday Lights Stroll in Salem', 'Live Music at the Newburyport Waterfront', 'Kids Gingerbread Workshop', 'Gloucester Winter Market']
    : ['Lecture: Revolutionary Boston', 'Fife and Drum Muster', 'Historic Walking Tour'];
  for (let d = 0; d < 14; d += 3) {
    const t = pick(titles);
    events.push({ title: t, url: host + '/events/', start_date: `${day(d)} 17:30:00`, end_date: `${day(d)} 20:00:00`, all_day: false, description: `<p>${t}. Everyone welcome.</p>`, image: false, cost: rnd() < .6 ? 'Free' : '$15', cost_details: { values: [] }, venue: north ? { venue: 'Salem Common', address: '1 Washington Sq', city: 'Salem', zip: '01970' } : { venue: 'Old North Church', address: '193 Salem St', city: 'Boston', zip: '02113' }, categories: [], tags: [] });
  }
  events.push({ title: 'Winter Windows Art Walk', url: host + '/events/', start_date: `${addDays(today, -5)} 00:00:00`, end_date: `${day(20)} 23:59:00`, all_day: true, description: 'Storefront art all along Essex Street.', image: false, cost: 'Free', venue: { venue: 'Essex Street', city: 'Salem', zip: '01970' }, categories: [{ name: 'Art' }], tags: [] });
  return { events, total_pages: 1 };
}

/* ---------- Brown (LiveWhale JSON) ---------- */

function livewhaleList() {
  return [0, 2, 4, 6].map(d => ({ title: pick(['Brown Jazz Band Winter Concert', 'Planetarium Night', 'Gallery Talk: Printmaking']), url: 'https://events.brown.edu/', date_iso: `${day(d)}T19:00:00-05:00`, date2_iso: `${day(d)}T21:00:00-05:00`, is_all_day: false, location_title: 'Granoff Center for the Creative Arts', location: 'Granoff Center for the Creative Arts', location_latitude: 41.82824, location_longitude: '-71.401438', cost: 'Free', event_types: ['Arts'] }));
}

/* ---------- boston.gov RSS ---------- */

function bostonGovRss(url) {
  if (url.includes('page=')) return '<rss><channel></channel></rss>';
  const item = (title, d, venue, line1, zip) => `<item><title>${title}</title><link>https://www.boston.gov/calendar/</link><description>&lt;p&gt;&lt;b&gt;Event Date:&lt;/b&gt;&lt;/p&gt;&lt;div class="date-recur-date"&gt;&lt;time datetime="${day(d)}T12:00:00Z"&gt;noon&lt;/time&gt;-&lt;time datetime="${day(d)}T14:00:00Z"&gt;2pm&lt;/time&gt;&lt;/div&gt;&lt;p class="address"&gt;&lt;span class="organization"&gt;${venue}&lt;/span&gt;&lt;span class="address-line1"&gt;${line1}&lt;/span&gt;&lt;span class="locality"&gt;Boston&lt;/span&gt;&lt;span class="postal-code"&gt;${zip}&lt;/span&gt;&lt;/p&gt;&lt;p&gt;Free family fun.&lt;/p&gt;</description></item>`;
  return `<rss><channel>${item("S'mores in the Park", 3, 'Franklin Park', '1 Franklin Park Rd', '02121')}${item('Abutters Meeting: 10 Main St', 4, 'Virtual', 'VIRTUAL', '')}${item('Winter Skate Night', 6, 'Frog Pond', 'Boston Common', '02108')}</channel></rss>`;
}

const NEWS = `<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Best things to do in Boston this weekend</title><link>https://www.universalhub.com/</link><pubDate>${new Date().toUTCString()}</pubDate></item>
<item><title>Where to see holiday lights around Boston</title><link>https://www.universalhub.com/</link><pubDate>${new Date().toUTCString()}</pubDate></item>
<item><title>Red Line delays expected this morning</title><link>https://www.universalhub.com/</link><pubDate>${new Date().toUTCString()}</pubDate></item>
<item><title>Free museum days this month</title><link>https://www.universalhub.com/</link><pubDate>${new Date().toUTCString()}</pubDate></item>
</channel></rss>`;

export function fixtureFor(url) {
  if (url.includes('ticketmaster.com')) return JSON.stringify(tmPage(url));
  if (url.includes('gateway.bibliocommons.com')) return JSON.stringify(bplPage());
  if (url.includes('trumba.com/calendars/gazette')) return JSON.stringify(trumbaList());
  if (url.includes('calendar.mit.edu/api')) return JSON.stringify(localistPage());
  if (url.includes('wp-json/tribe') && /northofboston|massachusetts250/.test(url)) return JSON.stringify(tribeJson(new URL(url).origin));
  if (url.includes('events.brown.edu/live/json')) return JSON.stringify(livewhaleList());
  if (url.includes('boston.gov/rss/events')) return bostonGovRss(url);
  if (url.includes('universalhub.com')) return NEWS;
  return null; // everything else "fails", which also tests that one broken source can't break the build
}
