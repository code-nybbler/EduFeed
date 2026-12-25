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

const results = {};
const failed = new Set();
for (const source of FEEDS) {
  try {
    const res = await fetch(source.url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const items = parseFeed(await res.text(), source);
    if (items.length === 0) throw new Error('no items found');
    results[source.feed] = [...(results[source.feed] ?? []), ...items];
    console.log(`${source.url}: ${items.length} items`);
  } catch (e) {
    failed.add(source.feed);
    console.warn(`${source.url}: ${e.message}`);
  }
}
// If any of a publisher's feeds failed, keep its older items alongside what did arrive.
for (const feed of failed) {
  results[feed] = results[feed] ? [...results[feed], ...(previous.items ?? []).filter((i) => i.feed === feed)] : null;
}

const now = new Date().toISOString();
const items = mergeNews(previous, results, now);
await mkdir('public', { recursive: true });
await writeFile(OUT, JSON.stringify({ generated: now, items }, null, 1));
console.log(`${items.length} news items published.`);
if (failed.size === new Set(FEEDS.map((f) => f.feed)).size) process.exit(1); // every publisher failed: show it as red
