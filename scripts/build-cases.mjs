// Run once a day (see .github/workflows/cases.yml). Writes public/cases.json.
// Needs Node 20+ and a free CourtListener token in COURTLISTENER_TOKEN.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { applyExpiry, mergeCases, plain, toCase, DAYS, addDays } from './cases-lib.mjs';

const DOJ = 'https://www.justice.gov/api/v1/press_releases.json';
const CL = 'https://www.courtlistener.com/api/rest/v4/search/';
const OUT = 'public/cases.json';
const PAGES = 8; // 50 releases each
const MAX_CHECKS = 40; // two requests each; a free token allows 125 a day
const CL_GAP_MS = 13000; // and 5 a minute

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.json();
}

async function releases() {
  const out = [];
  for (let page = 0; page < PAGES; page++) {
    const data = await getJson(`${DOJ}?${new URLSearchParams({ sort: 'date', direction: 'DESC', pagesize: '50', page })}`);
    if (!Array.isArray(data.results)) throw new Error('Unexpected reply from justice.gov');
    out.push(...data.results);
    await sleep(500);
  }
  return out;
}

function courtListener(token) {
  return async (params) => {
    await sleep(CL_GAP_MS);
    const data = await getJson(`${CL}?${new URLSearchParams(params)}`, { Authorization: `Token ${token}` });
    if (!Array.isArray(data.results)) throw new Error('Unexpected reply from CourtListener');
    return data.results;
  };
}

/**
 * 'withdraw' if the docket is closed or mentions a dismissal or acquittal, 'ok' if it was
 * found open with neither, 'unknown' if CourtListener doesn't have it.
 */
export async function checkDocket(item, search) {
  const q = `docketNumber:"${item.docket}"`;
  const dockets = (await search({ type: 'd', q, court: item.court })).filter((d) => d.court_id === item.court);
  if (dockets.length === 0) return 'unknown';
  if (dockets.some((d) => d.dateTerminated)) return 'withdraw';
  // If the field isn't there at all, we can't tell an open docket from a closed one.
  if (!dockets.every((d) => 'dateTerminated' in d)) return 'unknown';
  const hits = await search({ type: 'r', q: `${q} AND (dismiss* OR acquit* OR "nolle prosequi")`, court: item.court });
  return hits.some((d) => d.court_id === item.court) ? 'withdraw' : 'ok';
}

async function supremeCourt(search) {
  const results = await search({ type: 'o', q: 'criminal', court: 'scotus', order_by: 'dateFiled desc' });
  return results.slice(0, 10).map((r) => ({
    id: `case:opinion:${r.cluster_id}`,
    status: 'decision',
    topic: 'Supreme Court',
    title: r.caseName,
    extract: plain(r.syllabus || r.opinions?.[0]?.snippet).slice(0, 420) || 'A recent Supreme Court decision in a criminal law matter.',
    url: `https://www.courtlistener.com${r.absolute_url}`,
    date: new Date(r.dateFiled).toISOString(),
    source: 'CourtListener (Free Law Project)',
  }));
}

export async function build({ previous, blocked, incoming, search, now }) {
  const merged = mergeCases(previous, incoming, blocked);
  const withdrawn = new Set(merged.withdrawn);
  let cases = merged.cases.map((c) => ({ ...c }));

  if (search) {
    // Longest unchecked first, so every allegation gets its turn.
    const due = cases
      .filter((c) => c.status === 'charged' && c.court && c.docket && addDays(c.date, DAYS.charged) > now)
      .sort((a, b) => (a.checked ?? '').localeCompare(b.checked ?? ''))
      .slice(0, MAX_CHECKS);
    for (const item of due) {
      try {
        const result = await checkDocket(item, search);
        if (result === 'withdraw') withdrawn.add(item.id);
        item.checked = result === 'ok' ? now : undefined;
      } catch (e) {
        console.warn(`Could not check ${item.id}: ${e.message}`); // keeps its old check date, which lapses after a week
      }
    }
    try {
      cases = mergeCases({ cases, withdrawn: [...withdrawn] }, await supremeCourt(search), blocked).cases;
    } catch (e) {
      console.warn(`Supreme Court decisions skipped: ${e.message}`);
    }
  }

  return {
    generated: now,
    cases: applyExpiry(cases.filter((c) => !withdrawn.has(c.id)), now),
    withdrawn: [...withdrawn].slice(-2000),
  };
}

const readJson = async (path, fallback) => {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e; // a damaged file must not silently forget what was removed
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.COURTLISTENER_TOKEN;
  if (!token) console.warn('No COURTLISTENER_TOKEN: allegations cannot be checked and will expire quickly.');
  const result = await build({
    previous: await readJson(OUT, {}),
    blocked: (await readJson('scripts/case-blocklist.json', [])),
    incoming: (await releases()).map(toCase).filter(Boolean),
    search: token ? courtListener(token) : null,
    now: new Date().toISOString(),
  });
  await mkdir('public', { recursive: true });
  await writeFile(OUT, JSON.stringify(result, null, 1));
  console.log(`${result.cases.length} cases published, ${result.withdrawn.length} withdrawn.`);
}
