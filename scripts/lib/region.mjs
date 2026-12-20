// Where is an event? Greater Boston as the combined Boston–Worcester–Providence area:
// Suffolk, Middlesex, Essex, Norfolk, Plymouth, Worcester, Bristol, Barnstable and the Islands in
// Massachusetts, Rhode Island, and southern New Hampshire (Rockingham, Strafford, Hillsborough, Merrimack).
// The site calls these "areas"; the data field is still named `borough` (b) from the NYC codebase.
import { BORO as AREAS } from '../../src/core.js';

export { AREAS };
const [BOS, CAM, NORTH, WEST, SOUTH, WOR, COAST, RI, NH] = AREAS;

/* ---------- inside the region at all? ---------- */

export function inRegion(lat, lon) {
  if (!(lat > 41.15 && lat < 43.45 && lon > -72.15 && lon < -69.85)) return false;
  if (lat < 42.03 && lon < -71.8) return false;   // Connecticut, west of Rhode Island
  if (lat > 43.08 && lon > -70.86) return false;  // Maine, across the Piscataqua
  return true;
}

/* ---------- by ZIP code ---------- */

const ZIP5 = [
  // [from, to, area] for the mixed 021xx–024xx ring around Boston
  [2138, 2142, CAM], [2143, 2145, CAM], [2238, 2239, CAM], [2140, 2140, CAM],
  [2148, 2149, WEST], [2153, 2153, WEST], [2155, 2156, WEST], [2176, 2176, WEST], [2180, 2180, WEST],
  [2169, 2171, SOUTH], [2184, 2191, SOUTH], [2186, 2187, SOUTH],
  [2150, 2152, BOS], [2445, 2447, BOS], [2467, 2467, BOS],
  [2420, 2421, WEST], [2451, 2454, WEST], [2458, 2466, WEST], [2468, 2468, WEST], [2471, 2479, WEST], [2481, 2482, WEST], [2492, 2495, WEST],
  [2026, 2027, SOUTH], [2090, 2090, SOUTH],
];
export function areaFromZip(zip) {
  const z = String(zip || '').match(/\b(0\d{4})\b/)?.[1];
  if (!z) return null;
  const n = +z, p = z.slice(0, 3);
  for (const [a, b, area] of ZIP5) if (n >= a && n <= b) return area;
  if (p === '021' || p === '022') return BOS;
  if (['014', '015', '016'].includes(p)) return WOR;
  if (['017', '018'].includes(p)) {
    if ([1810, 1812, 1830, 1831, 1832, 1833, 1834, 1835, 1840, 1841, 1842, 1843, 1844, 1845, 1860].includes(n)) return NORTH;
    return WEST;
  }
  if (p === '019') return NORTH;
  if (p === '020' || p === '023') return SOUTH;
  if (p === '024') return WEST;
  if (p === '025' || p === '026') return COAST;
  if (p === '027') return COAST;
  if (p === '028' || p === '029') return RI;
  if (['030', '031', '033', '038'].includes(p)) return NH;
  return null; // western MA, Connecticut, Maine, northern NH, Vermont, New York…
}
/** True when the ZIP is a real US ZIP that falls outside the region. */
export const zipOutside = zip => { const z = String(zip || '').match(/^\d{5}$/)?.[0]; return !!z && !areaFromZip(z); };

/* ---------- by place name ---------- */

const TOWNS = [
  [CAM, /\b(cambridge|somerville|harvard square|central square|kendall square|porter square|davis square|inman square|assembly row|east cambridge|cambridgeport)\b/i],
  [BOS, /\b(boston|dorchester|roxbury|mattapan|jamaica plain|roslindale|west roxbury|hyde park|south boston|southie|east boston|charlestown|brighton|allston|back bay|beacon hill|north end|south end|fenway|seaport|fort point|downtown crossing|chinatown|mission hill|brookline|coolidge corner|chelsea|revere|winthrop|td garden|faneuil hall|copley|boston common|esplanade)\b/i],
  [NORTH, /\b(lynn|salem|peabody|beverly|marblehead|swampscott|saugus|lynnfield|danvers|gloucester|rockport|ipswich|newburyport|amesbury|haverhill|lawrence|methuen|north andover|andover|essex|manchester.by.the.sea|topsfield|hamilton|wenham|middleton|boxford|georgetown|rowley|newbury|salisbury|nahant)\b/i],
  [WEST, /\b(newton|waltham|watertown|belmont|arlington|lexington|concord|lincoln|bedford|burlington|woburn|winchester|medford|malden|everett|melrose|stoneham|wakefield|reading|wilmington|billerica|chelmsford|lowell|tewksbury|dracut|tyngsboro|westford|acton|maynard|sudbury|wayland|weston|framingham|natick|wellesley|needham|marlborough|hudson|ashland|hopkinton|holliston|sherborn|littleton|groton|ayer|pepperell|carlisle|boxborough|stow|chestnut hill)\b/i],
  [SOUTH, /\b(quincy|milton|braintree|weymouth|hingham|hull|cohasset|scituate|marshfield|duxbury|kingston|plymouth|pembroke|hanover|norwell|rockland|abington|whitman|hanson|brockton|randolph|holbrook|avon|stoughton|canton|sharon|dedham|westwood|norwood|walpole|foxborough|foxboro|gillette stadium|franklin|medway|millis|medfield|wrentham|easton|bridgewater|middleborough|carver|plympton|halifax)\b/i],
  [WOR, /\b(worcester|shrewsbury|westborough|northborough|grafton|auburn|millbury|leicester|holden|west boylston|boylston|clinton|leominster|fitchburg|gardner|southbridge|webster|oxford|sturbridge|spencer|milford|uxbridge|whitinsville|northbridge|sutton|charlton|dudley|mendon|hopedale|blackstone|bolton|lancaster|sterling|princeton|rutland|paxton|upton)\b/i],
  [COAST, /\b(new bedford|fall river|dartmouth|westport|fairhaven|acushnet|somerset|swansea|seekonk|rehoboth|taunton|attleboro|north attleborough|norton|dighton|freetown|raynham|wareham|marion|mattapoisett|lakeville|falmouth|barnstable|hyannis|sandwich|bourne|mashpee|yarmouth|dennis|harwich|chatham|brewster|orleans|eastham|wellfleet|truro|provincetown|cape cod|martha'?s vineyard|nantucket|edgartown|oak bluffs|vineyard haven|woods hole)\b/i],
  [RI, /\b(rhode island|providence|warwick|cranston|pawtucket|east providence|woonsocket|newport|westerly|barrington|narragansett|south kingstown|north kingstown|cumberland|johnston|smithfield|coventry|middletown|tiverton|little compton|jamestown|block island|central falls)\b/i],
  [NH, /\b(new hampshire|portsmouth|dover|durham|exeter|hampton|seabrook|derry|londonderry|nashua|manchester|somersworth|newmarket|stratham|merrimack|bedford,? nh)\b/i],
];

export function areaFromText(text) {
  const t = String(text || '');
  if (!t.trim()) return null;
  // A state written out wins over a town name (Salem NH vs Salem MA, Portsmouth RI vs NH).
  if (/,\s*(NH|N\.H\.)\b|\bNH\s+0\d{4}\b|new hampshire/i.test(t)) return NH;
  if (/,\s*(RI|R\.I\.)\b|\bRI\s+0\d{4}\b|rhode island/i.test(t)) return RI;
  if (/manchester.by.the.sea/i.test(t)) return NORTH;
  if (/\bbedford\b/i.test(t) && /new bedford/i.test(t)) return COAST;
  for (const [area, re] of TOWNS) if (re.test(t)) return area;
  return null;
}
/** A US state other than MA/RI/NH named in an address or venue: the event is outside the region. */
export const otherState = text => /,\s*(CT|ME|VT|NY|NJ|PA|CA|FL|TX|IL|DC|MD|VA|GA|WA|OR|CO|AZ|NC|OH|MI|MN)\b(\s+\d{5})?\s*(,|$)/.test(String(text || ''));

/* ---------- by coordinates: nearest town centre ---------- */

const REF = {
  [BOS]: [[42.358, -71.06], [42.35, -71.08], [42.336, -71.09], [42.30, -71.07], [42.27, -71.09], [42.31, -71.11], [42.285, -71.13], [42.28, -71.16], [42.255, -71.125], [42.33, -71.05], [42.375, -71.035], [42.377, -71.062], [42.35, -71.155], [42.353, -71.13], [42.332, -71.12], [42.39, -71.033], [42.408, -71.012], [42.376, -70.98], [42.345, -71.045], [42.366, -71.062]],
  [CAM]: [[42.373, -71.119], [42.365, -71.104], [42.363, -71.087], [42.388, -71.12], [42.396, -71.122], [42.38, -71.095], [42.392, -71.08], [42.38, -71.14], [42.36, -71.094], [42.39, -71.105]],
  [NORTH]: [[42.466, -70.95], [42.519, -70.897], [42.527, -70.929], [42.558, -70.88], [42.5, -70.857], [42.463, -71.01], [42.575, -70.93], [42.615, -70.66], [42.68, -70.84], [42.81, -70.87], [42.776, -71.077], [42.707, -71.163], [42.658, -71.137], [42.73, -71.19], [42.63, -70.85], [42.84, -70.93]],
  [WEST]: [[42.337, -71.209], [42.376, -71.236], [42.366, -71.183], [42.395, -71.178], [42.415, -71.156], [42.447, -71.225], [42.46, -71.35], [42.504, -71.196], [42.479, -71.152], [42.418, -71.106], [42.425, -71.066], [42.408, -71.054], [42.457, -71.062], [42.503, -71.075], [42.633, -71.316], [42.6, -71.367], [42.56, -71.27], [42.279, -71.416], [42.283, -71.349], [42.296, -71.293], [42.28, -71.235], [42.346, -71.552], [42.485, -71.43], [42.39, -71.42], [42.587, -71.44], [42.64, -71.2], [42.55, -71.17]],
  [SOUTH]: [[42.253, -71.002], [42.25, -71.066], [42.22, -71.0], [42.22, -70.94], [42.24, -70.89], [42.195, -70.725], [42.09, -70.71], [42.04, -70.67], [41.958, -70.667], [42.083, -71.018], [42.16, -71.04], [42.158, -71.145], [42.248, -71.177], [42.194, -71.2], [42.14, -71.25], [42.091, -71.264], [42.083, -71.396], [42.124, -71.1], [41.99, -70.975], [41.89, -70.91], [42.17, -71.33], [42.04, -71.35]],
  [WOR]: [[42.262, -71.802], [42.286, -71.715], [42.27, -71.616], [42.21, -71.69], [42.14, -71.52], [42.525, -71.76], [42.583, -71.802], [42.575, -71.998], [42.075, -72.03], [42.05, -71.88], [42.11, -72.08], [42.35, -71.85], [42.42, -71.68], [42.04, -71.68], [42.2, -71.95], [42.45, -71.95]],
  [COAST]: [[41.636, -70.934], [41.701, -71.155], [41.62, -70.99], [41.9, -71.09], [41.944, -71.285], [41.76, -70.72], [41.552, -70.615], [41.653, -70.282], [41.744, -70.48], [41.68, -69.96], [42.052, -70.186], [41.39, -70.6], [41.283, -70.1], [41.77, -71.13], [41.808, -71.337], [41.84, -71.2], [41.98, -71.18], [41.93, -69.98], [41.75, -70.08]],
  [RI]: [[41.824, -71.413], [41.70, -71.42], [41.78, -71.44], [41.878, -71.383], [41.814, -71.37], [42.003, -71.515], [41.49, -71.31], [41.377, -71.827], [41.45, -71.49], [41.48, -71.52], [41.67, -71.27], [41.6, -71.25], [41.92, -71.55], [41.17, -71.58], [41.70, -71.55], [41.93, -71.42], [41.58, -71.6], [41.74, -71.33]],
  [NH]: [[43.071, -70.763], [43.197, -70.874], [43.134, -70.926], [42.981, -70.948], [42.937, -70.839], [43.304, -70.976], [42.995, -71.455], [42.765, -71.468], [42.88, -71.33], [42.865, -71.37], [42.785, -71.2], [43.207, -71.537], [42.9, -70.87], [42.86, -71.49], [43.0, -71.1], [42.83, -71.65], [43.1, -71.3]],
};

export function areaFromCoords(lat, lon) {
  if (!inRegion(lat, lon)) return null;
  let best = null, bestD = Infinity;
  const k = Math.cos(lat * Math.PI / 180);
  for (const [area, pts] of Object.entries(REF)) for (const [y, x] of pts) {
    const d = (y - lat) ** 2 + ((x - lon) * k) ** 2;
    if (d < bestD) { bestD = d; best = area; }
  }
  return best;
}

export function normArea(s) {
  if (!s) return null;
  if (AREAS.includes(s)) return s;
  return areaFromText(s);
}

/** Ticketmaster / SeatGeek search circle that covers the whole region. */
export const CENTER = { lat: 42.36, lon: -71.06 };
