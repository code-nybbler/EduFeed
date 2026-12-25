// Fetches the raw material for one batch of the feed. What to fetch depends on
// the active filter (see filters.js):
//   all       random articles + articles like the user's likes + articles on the
//             topics they picked + On this day + a Commons image and video
//             (+ a nearby place, if the user opted in)
//   category  articles on one topic + Commons media for that topic
//   tag       everything carrying one tag, paged from the start (sequential)
//   search    Wikipedia articles and Commons media matching what was typed, best match first (sequential)
//   nearby    places and photos around the user, nearest first (sequential)
// Every source is independent: one failing never blocks the others.

import {
  fetchCategoryPage,
  fetchNearby,
  fetchNearbyPicked,
  fetchRandom,
  fetchRelated,
  fetchTopic,
  searchPage,
} from './wiki.js';
import { fetchOnThisDay } from './onThisDay.js';
import {
  fetchCommonsCategory,
  fetchCommonsImages,
  fetchCommonsNearby,
  fetchCommonsSearch,
  fetchCommonsVideos,
} from './commons.js';
import { fetchCases } from './cases.js';
import { fetchNews } from './news.js';
import { hiddenSources, sourceOf } from './origins.js';
import { BATCH, CASE_SLOTS, INTEREST_SHARE, MEDIA_SLOTS, NEWS_SLOTS, NEARBY_SLOTS, OTD_SLOTS, emptyParts, interestQuota } from './batch.js';
import { personalRatio, pickSeeds } from './profile.js';
import { categoryById, childrenOf, keywordsOf, topicsOf } from './filters.js';
import { pick, rand, shuffle } from './random.js';

// Ask for more articles than slots: some get filtered out, and a larger pool
// gives the media-first ranking something to choose from.
const EXTRA = 8;
const TOPICS_PER_BATCH = 3; // how many of the picked topics one batch draws from

/** Sequential feeds keep a cursor per source: a number (next offset) or null (exhausted). */
export function initialCursor(filter) {
  if (filter.type === 'tag' || filter.type === 'search') return { articles: 0, images: 0, videos: 0 };
  if (filter.type === 'nearby') return { articles: 0, media: 0 };
  return {};
}

async function pageOf(cursor, key, fetcher) {
  if (cursor[key] === null) return [];
  const { cards, next } = await fetcher(cursor[key]);
  cursor[key] = next; // only advances if the request succeeded
  return cards;
}

function collector() {
  const errors = [];
  const safe = (promise) =>
    promise.catch((e) => {
      errors.push(e);
      return [];
    });
  return { errors, safe };
}

// Most categories draw on Wikipedia's topic labels. Crime & Law has none, so it searches instead.
const categoryArticles = async (c, n) =>
  c.searches ? (await searchPage(pick(c.searches), n, rand(80))).cards : fetchTopic(pick(topicsOf(c)), n);

async function forYou({ profile, exclude, coords }) {
  const { errors, safe } = collector();
  const hidden = hiddenSources(profile);
  // With only court sources left on, show as many cases as a batch allows.
  const casesOnly = hidden.includes('wikipedia') && hidden.includes('commons');
  const nearbyOn = Boolean(coords && profile.settings?.nearby);
  // Court cases appear only for people who picked that topic.
  const casesOn = casesOnly || Boolean(profile.settings?.interests?.ids.includes('crime'));
  const slots = BATCH - OTD_SLOTS - MEDIA_SLOTS - (nearbyOn ? NEARBY_SLOTS : 0) - (casesOn ? 1 : 0) - 1; // the last 1 is for agency news

  const ratio = personalRatio(profile);
  const seeds = ratio > 0 ? pickSeeds(profile, 3) : [];
  const nPersonal = seeds.length ? Math.round(slots * ratio) : 0;
  const perSeed = seeds.length ? Math.ceil(nPersonal / seeds.length) + 3 : 0;

  // The topics picked at sign-up or on the Profile page. Unknown ids (a removed category) are ignored.
  const interests = (profile.settings?.interests?.ids ?? []).map(categoryById).filter(Boolean);
  const quota = interests.length ? interestQuota(slots, ratio) : 0;
  const drawn = quota > 0 ? shuffle(interests).slice(0, TOPICS_PER_BATCH) : [];
  const perTopic = drawn.length ? Math.ceil(quota / drawn.length) + 3 : 0;

  // Media is sometimes about a topic the user liked or picked instead of a featured one.
  const topicFor = (i) => {
    if (seeds.length && Math.random() < ratio) return seeds[i % seeds.length];
    if (interests.length && Math.random() < INTEREST_SHARE) return pick(keywordsOf(pick(interests)));
    return undefined;
  };

  const [random, related, interest, otd, images, videos, nearby, cases, news] = await Promise.all([
    safe(fetchRandom(slots - nPersonal + EXTRA)),
    Promise.all(seeds.map((title) => safe(fetchRelated(title, perSeed)))).then((lists) => lists.flat()),
    Promise.all(drawn.map((c) => safe(categoryArticles(c, perTopic)))).then((lists) => lists.flat()),
    safe(fetchOnThisDay(4, exclude)),
    safe(fetchCommonsImages(1, topicFor(0))),
    safe(fetchCommonsVideos(1, topicFor(1))),
    nearbyOn ? safe(fetchNearbyPicked(coords, 3, exclude)) : [],
    casesOn ? safe(fetchCases(casesOnly ? CASE_SLOTS : 1, exclude, hidden)) : [],
    // More news when Wikipedia and Commons are both off, to help fill the batch.
    safe(fetchNews(casesOnly ? NEWS_SLOTS : 1, { exclude, hidden, topics: interests.map((c) => c.id) })),
  ]);
  return { parts: { random, related, interest, otd, images, videos, nearby, cases, news }, errors };
}

async function byCategory(filter, { profile, exclude }) {
  const off = hiddenSources(profile);
  const newsCount = off.includes('wikipedia') && off.includes('commons') ? NEWS_SLOTS : 2;
  const category = categoryById(filter.id);
  if (!category) throw new Error('Unknown category.');
  const { errors, safe } = collector();
  const slots = BATCH - MEDIA_SLOTS - (category.otd ? OTD_SLOTS : 0) - (category.cases ? CASE_SLOTS : 0);

  const [random, otd, images, videos, cases, news] = await Promise.all([
    safe(categoryArticles(category, slots + EXTRA)),
    category.otd ? safe(fetchOnThisDay(4, exclude)) : [],
    safe(fetchCommonsImages(1, pick(keywordsOf(category)))),
    safe(fetchCommonsVideos(1, pick(keywordsOf(category)))),
    category.cases ? safe(fetchCases(CASE_SLOTS, exclude, hiddenSources(profile))) : [],
    safe(
      fetchNews(newsCount, {
        exclude,
        hidden: hiddenSources(profile),
        topics: [category.id, ...childrenOf(category.id).map((c) => c.id)],
        strict: true,
      })
    ),
  ]);
  return { parts: { random, otd, images, videos, cases, news }, errors };
}

async function byTag(filter, { cursor }) {
  const { errors, safe } = collector();
  const tag = filter.tag;
  const [random, images, videos] = await Promise.all([
    safe(pageOf(cursor, 'articles', (offset) => fetchCategoryPage(tag, 12, offset))),
    safe(pageOf(cursor, 'images', (offset) => fetchCommonsCategory({ video: false, category: tag, n: 6, offset }))),
    safe(pageOf(cursor, 'videos', (offset) => fetchCommonsCategory({ video: true, category: tag, n: 4, offset }))),
  ]);
  return { parts: { random, images, videos }, errors };
}

async function bySearch(filter, { cursor }) {
  const { errors, safe } = collector();
  const query = filter.query;
  const [random, images, videos] = await Promise.all([
    safe(pageOf(cursor, 'articles', (offset) => searchPage(query, 12, offset))),
    safe(pageOf(cursor, 'images', (offset) => fetchCommonsSearch({ video: false, query, n: 6, offset }))),
    safe(pageOf(cursor, 'videos', (offset) => fetchCommonsSearch({ video: true, query, n: 4, offset }))),
  ]);
  return { parts: { random, images, videos }, errors };
}

async function nearby({ cursor, coords }) {
  if (!coords) throw new Error('Your location is not available yet.');
  const { errors, safe } = collector();
  const [random, media] = await Promise.all([
    safe(pageOf(cursor, 'articles', (offset) => fetchNearby(coords, 10, offset))),
    safe(pageOf(cursor, 'media', (offset) => fetchCommonsNearby(coords, 12, offset))),
  ]);
  return {
    parts: {
      random,
      images: media.filter((c) => c.mediaType === 'image'),
      videos: media.filter((c) => c.mediaType === 'video'),
    },
    errors,
  };
}

/**
 * Fetches one round of source results for `filter`.
 * Returns { parts, errors }: parts keyed like emptyParts(), errors from any source that failed.
 */
export async function fetchParts(filter, ctx) {
  const result =
    filter.type === 'category'
      ? await byCategory(filter, ctx)
      : filter.type === 'tag'
        ? await byTag(filter, ctx)
        : filter.type === 'search'
          ? await bySearch(filter, ctx)
          : filter.type === 'nearby'
            ? await nearby(ctx)
            : await forYou(ctx);
  // Cards from sources the person switched off are dropped here, for every kind of feed.
  const hidden = hiddenSources(ctx.profile);
  const parts = Object.fromEntries(
    Object.entries({ ...emptyParts(), ...result.parts }).map(([key, cards]) => [
      key,
      cards.filter((c) => !hidden.includes(sourceOf(c))),
    ])
  );
  return { parts, errors: result.errors };
}
