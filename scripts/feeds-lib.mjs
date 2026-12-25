// RSS items from US science agencies -> feed cards. Pure functions, no network.

export const FEEDS = [
  { feed: 'nasa', url: 'https://www.nasa.gov/feeds/iotd-feed/', images: true },
  { feed: 'nasa', url: 'https://www.nasa.gov/news-release/feed/', images: false },
  { feed: 'nih', url: 'https://www.nih.gov/news-releases/feed.xml', images: false },
  { feed: 'noaa', url: 'https://oceanservice.noaa.gov/rss/nosnews.xml', images: false },
];

export const MAX_PER_FEED = 30;
export const MAX_AGE_DAYS = 120;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', copy: '©' };
const decode = (s) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

// Text may arrive as CDATA or as escaped HTML. Either way the result is plain text.
const text = (s) =>
  decode(decode(String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

const tag = (item, name) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(item)?.[1];

const clip = (s, max = 320) => (s.length <= max ? s : `${s.slice(0, s.lastIndexOf(' ', max))}…`);

// NASA's own pictures are free to use with credit; ones credited to others are not.
const THIRD_PARTY = /©|copyright|courtesy|used with permission/i;

export function parseFeed(xml, { feed, images }) {
  return (String(xml).match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []).flatMap((item) => {
    const title = text(tag(item, 'title'));
    const url = text(tag(item, 'link'));
    const date = new Date(text(tag(item, 'pubDate')));
    if (!title || !url.startsWith('https://') || Number.isNaN(date.getTime())) return [];
    const description = text(tag(item, 'description'));
    const enclosure = /<enclosure\s[^>]*>/i.exec(item)?.[0] ?? '';
    const picture = /type="image\//.test(enclosure) ? /url="(https:\/\/[^"]+)"/.exec(enclosure)?.[1] : null;
    return [{
      id: `news:${url}`,
      feed,
      title,
      extract: clip(description),
      image: images && picture && !THIRD_PARTY.test(description) ? decode(picture) : null,
      url,
      date: date.toISOString(),
    }];
  });
}

/** `results` maps a feed id to its fresh items, or null if it failed (yesterday's are then kept). */
export function mergeNews(previous, results, now) {
  const oldest = new Date(Date.parse(now) - MAX_AGE_DAYS * 86400000).toISOString();
  return Object.entries(results).flatMap(([feed, fresh]) => {
    const items = fresh ?? (previous.items ?? []).filter((i) => i.feed === feed);
    return [...new Map(items.map((i) => [i.id, i])).values()]
      .filter((i) => i.date > oldest)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, MAX_PER_FEED);
  });
}
