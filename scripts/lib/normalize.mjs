// Turns raw events from any source into one clean shape, then sorts out areas,
// categories, free/kid flags and duplicates.
import { cleanText, hash, safeUrl } from './util.mjs';
import { AREAS, areaFromZip, areaFromText, areaFromCoords, inRegion, normArea, zipOutside, otherState } from './region.mjs';

export const BOROUGHS = AREAS; // the areas of Greater Boston, see region.mjs

export const CATEGORIES = [
  // id, label, emoji, keyword regex (matched against title + tags + description)
  ['kids', 'Kids & Family', '🧸', /\b(kids?|children|child|family|families|toddler|tots?|storytime|story time|baby|babies|youth|teens?|puppet|ages? \d|grades? \d|camp|tween|playground|petting zoo|scavenger hunt|santa)\b/i],
  ['music', 'Music', '🎵', /\b(concert|music|jazz|band|dj|orchestra|symphony|choir|chorus|opera|hip.?hop|rock|punk|indie|folk|blues|salsa|r&b|rap|singer|songwriter|recital|live music|philharmonic|quartet|gospel|karaoke|caroling|carols)\b/i],
  ['comedy', 'Comedy', '😂', /\b(comedy|comedian|stand.?up|improv|open mic|sketch|funny|laugh)\b/i],
  ['theater', 'Theater & Dance', '🎭', /\b(theat(er|re)|broadway|musical|a play|new play|ballet|nutcracker|dance performance|dance company|cabaret|burlesque|drag|circus|magic show|performance art|nutcracker|rockettes)\b/i],
  ['film', 'Movies', '🎬', /\b(film|movie|cinema|screening|documentary|premiere|projection|outdoor movie)\b/i],
  ['art', 'Art & Museums', '🎨', /\b(art|arts|gallery|museum|exhibit|exhibition|painting|sculpture|photography|mural|craft|drawing|design|installation|opening reception|artist)\b/i],
  ['food', 'Food & Drink', '🍕', /\b(food|tasting|wine|beer|brew|cocktail|dinner|brunch|chef|cooking|culinary|eat|pizza|coffee|tea|bake|baking|dumpling|bbq|oyster|lobster|chowder|clam|cannoli)\b/i],
  ['markets', 'Fairs & Markets', '🛍️', /\b(market|farmers|greenmarket|flea|fair|street fair|bazaar|vendors?|holiday market|pop.?up shop|craft fair|swap|sale|sowa)\b/i],
  ['outdoors', 'Outdoors & Nature', '🌳', /\b(park|garden|nature|bird|birding|hike|hiking|walk|tour|kayak|canoe|beach|tree|outdoor|plant|wildlife|urban park ranger|stargaz|boat|ferry|botanical)\b/i],
  ['sports', 'Sports & Games', '⚽', /\b(sports?|game|basketball|baseball|soccer|football|hockey|tennis|celtics|bruins|red sox|patriots|new england revolution|revs|boston fleet|pwhl|hockey east|beanpot|wrestling|boxing|ufc|marathon|race|chess|esports|run club|swimming and diving|squash|pickleball|wrestling)\b/i],
  ['fitness', 'Fitness & Wellness', '🧘', /\b(fitness|yoga|zumba|pilates|workout|exercise|shape up|tai chi|meditation|wellness|aerobics|bootcamp|cycling|swim|running|line dance|strength|health)\b/i],
  ['nightlife', 'Nightlife & Parties', '🪩', /\b(party|parties|club|nightlife|rave|dance party|after.?hours|techno|house music|disco|bar crawl|happy hour|nye|new year'?s eve|burlesque|queer night)\b/i],
  ['learn', 'Talks & Learning', '🎓', /\b(talk|lecture|panel|workshop|class|seminar|reading|book|author|discussion|conversation|symposium|course|training|lesson|webinar|forum|library|science|history|tech|coding|career|networking|conference)\b/i],
  ['community', 'Community', '🤝', /\b(community|volunteer|clean.?up|it'?s my park|meeting|town hall|parade|festival|celebration|block party|open street|cultural|heritage|holiday|menorah|tree lighting|kwanzaa|lunar new year|diwali|pride)\b/i],
];
const CAT_IDS = new Set(CATEGORIES.map(c => c[0]));

/* ---------- categories & flags ---------- */

const NOT_FREE = /\$\s?\d|\bfee\b|\btickets? (start|from|required)|admission: \$|\bpaid\b/i;
const FREE = /\b(free( admission| event| entry| and open| for all| to (attend|the public))?|no cost|no charge|complimentary|pay.what.you.wish)\b/i;
const NOT_REALLY_FREE = /\b(gluten|sugar|dairy|nut|alcohol|smoke|scent|cruelty|fragrance|barrier|hands|tax|toll|hassle|stress|carbon|plastic|waste)[- ]free\b/gi;

export function classify(ev, hintCats = [], defaultCat) {
  const hay = `${ev.title} | ${(ev.tags || []).join(' ')} | ${ev.venue || ''} | ${ev.desc || ''}`.replace(NOT_REALLY_FREE, '');
  const titleTags = `${ev.title} | ${(ev.tags || []).join(' ')}`;
  const scores = new Map();
  for (const c of hintCats) if (CAT_IDS.has(c)) scores.set(c, 10);
  for (const [id, , , re] of CATEGORIES) if (re.test(titleTags)) scores.set(id, (scores.get(id) || 0) + 3);
  // fall back to the description only when the title and tags say nothing
  if (!scores.size) for (const [id, , , re] of CATEGORIES) if (re.test(ev.desc || '')) scores.set(id, (scores.get(id) || 0) + 1);
  let cats = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  if (!cats.length) cats = [defaultCat && CAT_IDS.has(defaultCat) ? defaultCat : 'community'];
  ev.cats = cats.slice(0, 3);
  if (ev.kids == null) ev.kids = cats.includes('kids') && !/\b(21\+|18\+|adults? only|over 21)\b/i.test(hay);
  if (ev.free == null) {
    if (ev.priceMin === 0) ev.free = true;
    else if (ev.priceMin > 0) ev.free = false;
    else ev.free = FREE.test(hay) && !NOT_FREE.test(`${ev.title} ${ev.price || ''}`);
  }
  if (!ev.price) {
    if (ev.free) ev.price = 'Free';
    else if (ev.priceMin > 0) ev.price = `$${Math.round(ev.priceMin)}${ev.priceMax > ev.priceMin ? '+' : ''}`;
  }
  return ev;
}

/* ---------- final shape ---------- */

export function finalize(raw, source) {
  const ev = { ...raw };
  ev.title = cleanText(ev.title, 140);
  if (!ev.title || !ev.start) return null;
  if (/^(virtual|online|zoom)\b|\((online|virtual)\)|\bonline presentation\b/i.test(ev.title) || /\b(virtual( event)?|online only|via zoom|zoom|webinar)\b/i.test(ev.venue || '')) return null; // in-person events only
  ev.desc = cleanText(ev.desc, 300);
  ev.venue = cleanText(ev.venue, 120);
  ev.address = cleanText(ev.address, 160);
  ev.url = safeUrl(ev.url);
  ev.image = safeUrl(ev.image);
  ev.tags = (ev.tags || []).map(t => cleanText(t)).filter(Boolean);
  ev.source = source.name;
  ev.sourceId = source.id;
  if (!ev.venue && source.venue) { ev.venue = source.venue; ev.address ||= source.address || ''; }
  const zip = String(ev.zip || '').match(/^\d{5}/)?.[0] || String(ev.address || '').match(/\b(0\d{4})(?:-\d{4})?\s*$/)?.[1];
  if (zip && zipOutside(zip)) return null; // a postcode outside the region (western MA, Connecticut, Maine…)
  if (otherState(ev.address) || otherState(ev.venue)) return null;
  if (ev.lat && !inRegion(ev.lat, ev.lon)) { ev.lat = ev.lon = undefined; if (!source.borough) return null; }
  ev.borough = normArea(ev.borough)
    || areaFromZip(zip)
    || (ev.lat ? areaFromCoords(ev.lat, ev.lon) : null)
    || areaFromText(`${ev.address} ${ev.venue}`)
    || normArea(source.borough)
    || null;
  if (!ev.borough) return null; // we only list events we can place in one of the areas
  classify(ev, ev.hintCats || [], source.defaultCategory);
  ev.id = hash(`${source.id}|${ev.title}|${ev.start}|${ev.venue}`);
  return ev;
}

const normTitle = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|an|at|in|live|presents?|boston)\b/g, '').replace(/\s+/g, ' ').trim();
const richness = e => (e.image ? 2 : 0) + (e.price ? 1 : 0) + (e.desc ? 1 : 0) + (e.lat ? 1 : 0) + (e.url ? 1 : 0);

export function dedupe(events) {
  const byKey = new Map();
  for (const e of events) {
    const key = `${normTitle(e.title)}|${e.start.slice(0, 13)}`;
    const prev = byKey.get(key);
    if (!prev || richness(e) > richness(prev)) byKey.set(key, e);
  }
  return [...byKey.values()];
}

/**
 * Many feeds list a long-running thing (a holiday market, a gallery show) once per day.
 * Runs of 3+ consecutive days with the same title and venue become one multi-day event.
 */
export function mergeRuns(events) {
  const groups = new Map();
  for (const e of events) {
    const k = `${e.sourceId}|${normTitle(e.title)}|${(e.venue || '').toLowerCase()}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const out = [];
  const dayNum = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
  for (const list of groups.values()) {
    // only things that run all day or most of the day (markets, exhibitions); a daily 1-hour class stays separate
    const long = e => e.allDay || (e.end && e.end.slice(0, 10) === e.start.slice(0, 10) && (Date.parse(e.end + 'Z') - Date.parse(e.start + 'Z')) >= 6 * 36e5);
    if (list.length < 3 || !list.every(long)) { out.push(...list); continue; }
    list.sort((a, b) => a.start.localeCompare(b.start));
    let run = [list[0]];
    const flush = () => {
      if (run.length >= 3) {
        const first = run[0], last = run[run.length - 1];
        out.push({ ...first, end: last.end && last.end > last.start ? last.end : `${last.start.slice(0, 10)}T23:59`, allDay: true });
      } else out.push(...run);
    };
    for (let i = 1; i < list.length; i++) {
      const gap = dayNum(list[i].start) - dayNum(run[run.length - 1].start);
      if (gap === 1) run.push(list[i]);
      else if (gap === 0) continue; // same day twice: keep the first
      else { flush(); run = [list[i]]; }
    }
    flush();
  }
  return out;
}
