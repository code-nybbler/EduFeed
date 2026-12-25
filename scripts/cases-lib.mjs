// Rules for turning Justice Department press releases into feed cards, and for
// deciding what may stay up. Pure functions, no network. The guiding rule:
// when the status of an allegation is in doubt, it comes down.

export const DAYS = {
  unchecked: 14, // an allegation with no docket we could check
  charged: 180, // an allegation that keeps passing its docket check
  checkLasts: 7, // after this long without a successful check, it counts as unchecked
  decided: 365, // convictions, sentences and court decisions
};

const DAY = 86400000;
export const addDays = (iso, days) => new Date(Date.parse(iso) + days * DAY).toISOString();

export function plain(html) {
  return String(html ?? '')
    .replace(/<(br|\/p|\/div)[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&#0?39;|&rsquo;|&lsquo;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .trim();
}

// Order matters: "found not guilty" must not read as a conviction.
const STATUSES = [
  ['dismissed', /\b(dismiss\w*|acquit\w*|not guilty|charges? (dropped|withdrawn)|overturn\w*|vacat\w*|exonerat\w*)\b/i],
  ['sentenced', /\b(sentenced|sentencing)\b/i],
  ['convicted', /\b(convict\w*|found guilty|pleads? guilty|pleaded guilty|pled guilty)\b/i],
  ['charged', /\b(charg\w*|indict\w*|arrest\w*|complaint|accused|alleg\w*)\b/i],
];
export const statusOf = (title) => STATUSES.find(([, re]) => re.test(title))?.[0] ?? null;

export const INTERESTING = [
  ['Cybercrime', /\b(hack\w*|ransomware|cyber\w*|botnet|dark ?web|cryptocurrenc\w+)\b/i],
  ['Public corruption', /\b(brib\w+|corruption|kickbacks?|embezzl\w+)\b/i],
  ['Espionage', /\b(espionage|spying|classified (information|documents)|foreign agent)\b/i],
  ['Art and heists', /\b(artworks?|paintings?|antiquit\w+|artifacts?|heist|forger\w+|counterfeit\w*)\b/i],
  ['Major fraud', /\b(ponzi|\$[\d.,]+ (million|billion)[^.]{0,60}(fraud|scheme)|(fraud|scheme)[^.]{0,60}\$[\d.,]+ (million|billion))/i],
  ['Wildlife trafficking', /\b(wildlife|ivory|poach\w+|endangered species)\b/i],
];

// Never shown: anything involving children or sexual offences.
const EXCLUDED = /\b(juveniles?|minors?|child(ren)?|teen(ager)?s?|sex\w*|porn\w*|rape\w*|(1[0-7]|[1-9])[- ]year[- ]old)\b/i;

const STATES = {
  Alabama: 'al', Alaska: 'ak', Arizona: 'az', Arkansas: 'ar', California: 'ca', Colorado: 'co', Connecticut: 'ct',
  Delaware: 'de', 'District of Columbia': 'dc', Florida: 'fl', Georgia: 'ga', Hawaii: 'hi', Idaho: 'id',
  Illinois: 'il', Indiana: 'in', Iowa: 'ia', Kansas: 'ks', Kentucky: 'ky', Louisiana: 'la', Maine: 'me',
  Maryland: 'md', Massachusetts: 'ma', Michigan: 'mi', Minnesota: 'mn', Mississippi: 'ms', Missouri: 'mo',
  Montana: 'mt', Nebraska: 'ne', Nevada: 'nv', 'New Hampshire': 'nh', 'New Jersey': 'nj', 'New Mexico': 'nm',
  'New York': 'ny', 'North Carolina': 'nc', 'North Dakota': 'nd', Ohio: 'oh', Oklahoma: 'ok', Oregon: 'or',
  Pennsylvania: 'pa', 'Puerto Rico': 'pr', 'Rhode Island': 'ri', 'South Carolina': 'sc', 'South Dakota': 'sd',
  Tennessee: 'tn', Texas: 'tx', Utah: 'ut', Vermont: 'vt', Virginia: 'va', Washington: 'wa',
  'West Virginia': 'wv', Wisconsin: 'wi', Wyoming: 'wy',
};
const PARTS = { Northern: 'n', Southern: 's', Eastern: 'e', Western: 'w', Middle: 'm', Central: 'c' };

/** "USAO - New York, Southern" -> CourtListener's court id "nysd". */
export function courtId(office) {
  const m = /^USAO\s*-\s*([^,]+?)(?:,\s*(\w+))?$/.exec(String(office ?? '').trim());
  if (!m || !STATES[m[1]]) return null;
  if (m[1] === 'District of Columbia') return 'dcd';
  return `${STATES[m[1]]}${m[2] ? (PARTS[m[2]] ?? '') : ''}d`;
}

export const docketNumber = (text) => /\b\d{1,2}:\d{2}-(cr|mj)-\d{2,6}\b/i.exec(text)?.[0].toLowerCase() ?? null;

const firstSentences = (text, max = 420) => {
  const flat = text.replace(/\n/g, ' ');
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
};

/** One press release -> a case, or null if it isn't one we show. Dismissals are returned so they can remove cases. */
export function toCase(release) {
  const title = plain(release.title);
  const body = plain(release.body);
  const status = statusOf(title);
  if (!status || !release.url) return null;
  const seconds = Number(release.date);
  const date = new Date(Number.isFinite(seconds) ? seconds * 1000 : release.date);
  if (Number.isNaN(date.getTime())) return null;

  const court = courtId(release.component?.[0]?.name ?? release.name);
  const docket = docketNumber(body);
  const id = court && docket ? `case:${court}:${docket}` : `case:${release.uuid}`;
  const base = { id, status, court, docket, url: release.url, date: date.toISOString() };
  if (status === 'dismissed') return base;

  if (EXCLUDED.test(`${title} ${body}`)) return null;
  const topic = INTERESTING.find(([, re]) => re.test(`${title} ${body.slice(0, 1500)}`))?.[0];
  if (!topic) return null;
  return { ...base, topic, title, extract: firstSentences(body), source: 'U.S. Department of Justice' };
}

const RANK = { charged: 1, convicted: 2, sentenced: 3, decision: 3 };

/**
 * Combines yesterday's file with today's releases. A case removed once stays removed.
 * `blocked` lists ids or source URLs removed by hand.
 */
export function mergeCases(previous, incoming, blocked = []) {
  const withdrawn = new Set(previous.withdrawn ?? []);
  const cases = new Map((previous.cases ?? []).map((c) => [c.id, c]));
  for (const item of [...incoming].sort((a, b) => a.date.localeCompare(b.date))) {
    if (item.status === 'dismissed') {
      withdrawn.add(item.id);
      continue;
    }
    const old = cases.get(item.id);
    if (!old || RANK[item.status] >= RANK[old.status]) {
      const same = old?.status === item.status;
      cases.set(item.id, same ? { ...item, checked: old.checked } : item);
    }
  }
  for (const c of cases.values()) {
    if (blocked.includes(c.id) || blocked.includes(c.url)) withdrawn.add(c.id);
  }
  for (const id of withdrawn) cases.delete(id);
  return { cases: [...cases.values()], withdrawn: [...withdrawn] };
}

/** Sets each case's expiry date and drops the expired ones. */
export function applyExpiry(cases, now) {
  return cases
    .map((old) => {
      const c = old.checked && addDays(old.checked, DAYS.checkLasts) <= now ? { ...old, checked: undefined } : old;
      const days = c.status !== 'charged' ? DAYS.decided : c.checked ? DAYS.charged : DAYS.unchecked;
      return { ...c, expires: addDays(c.date, days) };
    })
    .filter((c) => c.expires > now);
}
