// Court case cards, read from cases.json (built daily by scripts/build-cases.mjs).
// The site applies its own checks too, so that if the daily update stops running,
// old allegations don't stay up.

import { shuffle } from './random.js';
import { sourceOf } from './origins.js';

const STALE_MS = 3 * 86400000;

export function isShowable(c, generated, now = Date.now()) {
  if (!(Date.parse(c.expires) > now)) return false;
  return c.status !== 'charged' || now - Date.parse(generated) <= STALE_MS;
}

const toCard = (c) => ({ ...c, kind: 'case', image: null, categories: [], seedTitle: null });

export async function loadCases() {
  const base = import.meta.env?.BASE_URL ?? './';
  const res = await fetch(`${base}cases.json`, { cache: 'no-cache' }); // always revalidate: cases get withdrawn
  if (!res.ok) throw new Error(`Court cases error ${res.status}`);
  const data = await res.json();
  return (data.cases ?? []).filter((c) => isShowable(c, data.generated)).map(toCard);
}

/** Up to `n` cases not in `exclude`, picked at random. */
export async function fetchCases(n, exclude = new Set(), hidden = []) {
  const open = (await loadCases()).filter((c) => !exclude.has(c.id) && !hidden.includes(sourceOf(c)));
  return shuffle(open).slice(0, n);
}

/** Saved and liked cases are always re-read, so they show the latest status or disappear. */
export async function fetchCasesByIds(ids) {
  const wanted = new Set(ids);
  return new Map((await loadCases()).filter((c) => wanted.has(c.id)).map((c) => [c.id, c]));
}
