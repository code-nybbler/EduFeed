// Science agency news cards, read from news.json (built daily by scripts/build-news.mjs).

import { shuffle } from './random.js';

// The categories each publisher belongs to (ids from filters.js).
export const FEED_TOPICS = { nasa: ['space', 'science'], nih: ['health'], noaa: ['nature'] };

/**
 * Up to `n` items not in `exclude` from publishers that are switched on.
 * `topics`: with `strict`, only matching publishers; without it, matching ones are preferred.
 */
export async function fetchNews(n, { exclude = new Set(), hidden = [], topics = [], strict = false } = {}) {
  const base = import.meta.env?.BASE_URL ?? './';
  const res = await fetch(`${base}news.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`News error ${res.status}`);
  const open = ((await res.json()).items ?? []).filter((i) => !exclude.has(i.id) && !hidden.includes(i.feed));
  const matching = open.filter((i) => FEED_TOPICS[i.feed]?.some((t) => topics.includes(t)));
  const pool = strict || matching.length > 0 ? matching : open;
  return shuffle(pool)
    .slice(0, n)
    .map((i) => ({ ...i, kind: 'news', categories: [], seedTitle: null }));
}
