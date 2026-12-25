// Run once a day (see .github/workflows/cases.yml). Writes public/news.json.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { FEEDS, mergeNews, parseFeed } from './feeds-lib.mjs';

const OUT = 'public/news.json';

let previous = { items: [] };
try {
  previous = JSON.parse(await readFile(OUT, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') console.warn(`Ignoring the old file: ${e.message}`);
}

async function read(url, source) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return parseFeed(await res.text(), source);
}

const results = {};
const working = new Set();
for (const source of FEEDS) {
  results[source.feed] ??= [];
  const seen = new Set();
  for (let page = 1; page <= (source.pages ?? 1); page++) {
    const url = page === 1 ? source.url : `${source.url}?paged=${page}`;
    try {
      const items = (await read(url, source)).filter((i) => !seen.has(i.id));
      if (items.length === 0) {
        if (page === 1) console.warn(`${url}: no items found`);
        break;
      }
      items.forEach((i) => seen.add(i.id));
      results[source.feed].push(...items);
      working.add(source.feed);
      console.log(`${url}: ${items.length} items`);
    } catch (e) {
      console.warn(`${url}: ${e.message}`);
      break;
    }
  }
}

const now = new Date().toISOString();
const items = mergeNews(previous, results, now);
await mkdir('public', { recursive: true });
await writeFile(OUT, JSON.stringify({ generated: now, items }, null, 1));
console.log(`${items.length} news items published.`);
if (working.size === 0) process.exit(1); // every publisher failed: show it as red
