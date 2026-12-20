import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseICS, parseRSS } from '../scripts/lib/parsers.mjs';
import { finalize, dedupe } from '../scripts/lib/normalize.mjs';
import { areaFromZip, areaFromCoords, areaFromText, inRegion } from '../scripts/lib/region.mjs';
import { normTime } from '../scripts/lib/util.mjs';
import { campusFilter } from '../scripts/lib/sources.mjs';
import * as core from '../src/core.js';

test('time normalisation keeps Boston local time', () => {
  assert.equal(normTime('2026-12-19T19:30:00.000'), '2026-12-19T19:30');
  assert.equal(normTime('2026-12-20T00:30:00Z'), '2026-12-19T19:30');      // EST = UTC-5
  assert.equal(normTime('2026-07-04T23:00:00Z'), '2026-07-04T19:00');      // EDT = UTC-4
  assert.equal(normTime('2026-12-19'), '2026-12-19T00:00');
});

test('ICS parser handles TZID, UTC, all-day and folded lines', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Long title that is\r\n  folded\r\nDTSTART;TZID=America/New_York:20261219T180000\r\nLOCATION:Hall\\, Room 1\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:UTC one\r\nDTSTART:20261220T010000Z\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:All day\r\nDTSTART;VALUE=DATE:20261221\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const [a, b, c] = parseICS(ics);
  assert.equal(a.SUMMARY, 'Long title that is folded');
  assert.equal(a.DTSTART.t, '2026-12-19T18:00');
  assert.equal(a.LOCATION, 'Hall, Room 1');
  assert.equal(b.DTSTART.t, '2026-12-19T20:00');
  assert.equal(c.DTSTART.allDay, true);
});

test('RSS parser reads LiveWhale and georss fields', () => {
  const [it] = parseRSS('<rss><channel><item><title><![CDATA[Talk & Tea]]></title><link>https://x.edu/e/1</link><pubDate>Sat, 19 Dec 2026 23:00:00 GMT</pubDate><georss:featurename>Kimmel</georss:featurename><georss:point>40.73 -73.99</georss:point><livewhale:categories>Free|Open to the Public</livewhale:categories></item></channel></rss>');
  assert.equal(it.title, 'Talk & Tea');
  assert.equal(it.location, 'Kimmel');
  assert.deepEqual(it.categories, ['Free', 'Open to the Public']);
});

test('area detection', () => {
  assert.equal(areaFromZip('02116'), 'Boston');
  assert.equal(areaFromZip('02139'), 'Cambridge & Somerville');
  assert.equal(areaFromZip('02144'), 'Cambridge & Somerville');
  assert.equal(areaFromZip('01970'), 'North Shore');
  assert.equal(areaFromZip('01852'), 'MetroWest & Lowell');
  assert.equal(areaFromZip('02169'), 'South Shore');
  assert.equal(areaFromZip('01608'), 'Worcester area');
  assert.equal(areaFromZip('02740'), 'South Coast & Cape');
  assert.equal(areaFromZip('02903'), 'Rhode Island');
  assert.equal(areaFromZip('03801'), 'New Hampshire');
  assert.equal(areaFromZip('01002'), null);   // Amherst, western MA
  assert.equal(areaFromZip('06103'), null);   // Hartford, CT
  assert.equal(areaFromZip('10001'), null);   // New York
  assert.equal(areaFromCoords(42.3662, -71.0621), 'Boston');                // TD Garden
  assert.equal(areaFromCoords(42.3736, -71.1190), 'Cambridge & Somerville'); // Harvard Square
  assert.equal(areaFromCoords(42.5195, -70.8967), 'North Shore');           // Salem
  assert.equal(areaFromCoords(42.6334, -71.3162), 'MetroWest & Lowell');    // Lowell
  assert.equal(areaFromCoords(42.0909, -71.2643), 'South Shore');           // Gillette Stadium
  assert.equal(areaFromCoords(42.2626, -71.8023), 'Worcester area');        // Worcester
  assert.equal(areaFromCoords(41.6532, -70.2827), 'South Coast & Cape');    // Hyannis
  assert.equal(areaFromCoords(41.8240, -71.4128), 'Rhode Island');          // Providence
  assert.equal(areaFromCoords(43.0718, -70.7626), 'New Hampshire');         // Portsmouth
  assert.equal(inRegion(41.7681, -72.6764), false);                          // Hartford
  assert.equal(inRegion(43.0884, -70.7364), false);                          // Kittery, Maine
  assert.equal(inRegion(42.3732, -72.5199), false);                          // Amherst
  assert.equal(areaFromText('Live at The Sinclair, Cambridge'), 'Cambridge & Somerville');
  assert.equal(areaFromText('Town Common, Salem, NH'), 'New Hampshire');
  assert.equal(areaFromText('Salem Common, Salem'), 'North Shore');
  assert.equal(areaFromText('Bristol, RI'), 'Rhode Island');
});

test('events outside the region are dropped, local ones are classified', () => {
  const src = { id: 't', name: 'Test' };
  assert.equal(finalize({ title: 'Show', start: '2026-12-19T20:00', zip: '06103', venue: 'XL Center' }, src), null);
  assert.equal(finalize({ title: 'Show', start: '2026-12-19T20:00', venue: 'Fenway Park', lat: 40.75, lon: -73.99 }, src), null);
  const e = finalize({ title: 'Free Jazz Concert for Families', start: '2026-12-19T15:00', zip: '02130', venue: 'Arnold Arboretum' }, src);
  assert.equal(e.borough, 'Boston');
  assert.ok(e.cats.includes('music'));
  assert.ok(e.cats.includes('kids'));
  assert.equal(e.free, true);
  const g = finalize({ title: 'Gluten-free baking class', start: '2026-12-19T15:00', zip: '02139', desc: 'Tickets $40' }, src);
  assert.equal(g.free, false);
  // no address at all: falls back to the source's area
  assert.equal(finalize({ title: 'Story Time', start: '2026-12-19T10:00' }, { id: 'b', name: 'B', borough: 'Boston' }).borough, 'Boston');
  assert.ok(finalize({ title: 'Lecture: The American Revolution', start: '2026-12-19T10:00', zip: '02108' }, src).cats.includes('learn'));
});

test('campus filter drops away games, student-only and holiday entries', () => {
  assert.equal(campusFilter({ title: "Women's Basketball at Williams", start: 'x' }), null);
  assert.equal(campusFilter({ title: 'IAP Opportunity for MIT Grad Students', start: 'x', venue: 'Building 10' }), null);
  assert.equal(campusFilter({ title: 'Christmas', start: 'x', allDay: true }), null);
  assert.equal(campusFilter({ title: 'Game at the Gym', start: 'x', venue: 'Hartford, CT' }), null);
  assert.ok(campusFilter({ title: "Men's Ice Hockey vs Union", start: 'x', venue: 'Meehan Auditorium' }));
  assert.ok(campusFilter({ title: 'Public Lecture: Whales', start: 'x', venue: 'HMNH, Cambridge, MA' }));
});

test('dedupe keeps the richer copy', () => {
  const a = { title: 'The Velvet Hours', start: '2026-12-19T20:00' };
  const b = { title: 'Velvet Hours', start: '2026-12-19T20:30', image: 'https://x/y.jpg', url: 'https://x' };
  const out = dedupe([a, b]);
  assert.equal(out.length, 1);
  assert.equal(out[0].image, 'https://x/y.jpg');
});

test('when filters', () => {
  const now = '2026-12-18T17:15'; // a Friday
  const ev = (s, extra = {}) => ({ s, ...extra });
  assert.ok(core.matchesWhen(ev('2026-12-18T19:00'), 'tonight', now));
  assert.ok(!core.matchesWhen(ev('2026-12-18T10:00'), 'today', now));            // already over
  assert.ok(core.matchesWhen(ev('2026-12-18T16:30'), 'now', now));               // started 45 min ago
  assert.ok(core.matchesWhen(ev('2026-12-19T12:00'), 'weekend', now));
  assert.ok(core.matchesWhen(ev('2026-12-20T12:00'), 'weekend', now));
  assert.ok(!core.matchesWhen(ev('2026-12-21T12:00'), 'weekend', now));
  assert.ok(core.matchesWhen(ev('2026-12-10T00:00', { e: '2027-01-05T23:59', a: 1 }), 'today', now)); // ongoing exhibition
  assert.ok(core.matchesWhen(ev('2026-12-24T12:00'), 'week', now));
  assert.ok(!core.matchesWhen(ev('2026-12-26T12:00'), 'week', now));
  // Monday: weekend means the coming Fri evening..Sun
  assert.ok(!core.matchesWhen(ev('2026-12-25T12:00'), 'weekend', '2026-12-21T09:00'));
  assert.ok(core.matchesWhen(ev('2026-12-25T19:00'), 'weekend', '2026-12-21T09:00'));
});
