import fs from 'node:fs';

const FEEDS = [
  {
    name: 'Bing News',
    url: 'https://www.bing.com/news/search?q=%22GTA+6%22+OR+%22GTA+VI%22+OR+%22Grand+Theft+Auto+VI%22&format=rss&mkt=en-US',
    preFiltered: true,
  },
  {
    name: 'IGN',
    url: 'https://feeds.feedburner.com/ign/games-all',
    preFiltered: false,
  },
  {
    name: 'Eurogamer',
    url: 'https://www.eurogamer.net/feed/news',
    preFiltered: false,
  },
  {
    name: 'VGC',
    url: 'https://www.videogameschronicle.com/feed/',
    preFiltered: false,
  },
  {
    name: 'GamesRadar',
    url: 'https://www.gamesradar.com/feeds.xml',
    preFiltered: false,
  },
  {
    name: 'Google News',
    url: 'https://news.google.com/rss/search?q=(%22GTA+6%22+OR+%22GTA+VI%22+OR+%22Grand+Theft+Auto+VI%22)+when:14d&hl=en-US&gl=US&ceid=US:en',
    preFiltered: true,
  },
];

const GTA6_REGEX = /\b(gta\s*6|gta\s*vi|grand\s+theft\s+auto\s*(6|vi)|leonida|vice\s+city)\b/i;

const PINNED_GUIDE_IDS = new Set([
  'news_004',
  'news_005',
  'news_006',
  'news_009',
  'news_010',
]);

function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&#8217;|&#8216;/g, "'")
    .replace(/&#8220;|&#8221;/g, '"')
    .replace(/&#8211;|&#8212;/g, '-')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyArticle(title) {
  const t = title.toLowerCase();
  if (/patch|update|hotfix|bug|fix|notes/.test(t)) {
    return { category: 'patch', tag: 'PATCH UPDATE' };
  }
  if (/online|multiplayer|pc\b|steam|release window/.test(t)) {
    return { category: 'online', tag: 'ONLINE & PC' };
  }
  if (/fps|ps5|xbox|graphics|ray|tech|performance|resolution|pro/.test(t)) {
    return { category: 'tech', tag: 'TECH' };
  }
  if (/guide|tip|how to|cheat|trophy|achievement|100%|secret|map|location/.test(t)) {
    return { category: 'guide', tag: 'GUIDE' };
  }
  return { category: 'news', tag: 'NEWS' };
}

function formatDate(dateObj) {
  return dateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

function parseFeed(xml, feed) {
  const items = [];
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];

  for (const block of blocks) {
    const rawTitle = decodeEntities(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const rawDesc = decodeEntities(
      block.match(/<(description|summary)[^>]*>([\s\S]*?)<\/\1>/i)?.[1] || ''
    );
    const pubDateStr = decodeEntities(
      block.match(/<(pubDate|published|updated)[^>]*>([\s\S]*?)<\/\1>/i)?.[1] || ''
    );
    const sourceTag = decodeEntities(
      block.match(/<(source|news:Source)[^>]*>([\s\S]*?)<\/\1>/i)?.[1] || ''
    );

    if (!rawTitle) continue;
    if (!feed.preFiltered && !GTA6_REGEX.test(`${rawTitle} ${rawDesc}`)) continue;

    let cleanTitle = rawTitle;
    if (sourceTag && cleanTitle.endsWith(` - ${sourceTag}`)) {
      cleanTitle = cleanTitle.slice(0, -(` - ${sourceTag}`).length).trim();
    } else if (feed.preFiltered) {
      const idx = cleanTitle.lastIndexOf(' - ');
      if (idx > 25) cleanTitle = cleanTitle.slice(0, idx).trim();
    }

    const parsedDate = new Date(pubDateStr);
    const timestamp = Number.isNaN(parsedDate.getTime()) ? Date.now() : parsedDate.getTime();
    const formattedDate = formatDate(new Date(timestamp));
    const sourceLabel = sourceTag || feed.name;
    const { category, tag } = classifyArticle(cleanTitle);

    const shortDesc =
      rawDesc && rawDesc.length > 35 && !rawDesc.toLowerCase().startsWith(cleanTitle.toLowerCase())
        ? rawDesc.slice(0, 220).trim()
        : `${cleanTitle}. Reported by ${sourceLabel} on ${formattedDate}.`;

    const normKey = cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 45);
    if (!normKey) continue;

    items.push({
      _ts: timestamp,
      _key: normKey,
      id: `live_${normKey.slice(0, 16)}`,
      title: cleanTitle,
      category,
      date: formattedDate,
      readTime: '2 min read',
      featured: false,
      tag,
      summary: shortDesc,
      bullets: [
        `Source: ${sourceLabel}`,
        `Published: ${formattedDate}`,
        'Automatically synced live to your Leonida Companion news feed.',
      ],
      body: `${cleanTitle}\n\n${shortDesc}\n\nLatest Grand Theft Auto VI coverage reported by ${sourceLabel} (${formattedDate}). Our live feed updates automatically every 6 hours with the newest patches, Rockstar announcements, tips, and community discoveries across Leonida.`,
    });
  }

  return items;
}

async function fetchWithRetry(feed) {
  try {
    const res = await fetch(feed.url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      console.warn(`[WARN] ${feed.name} returned HTTP ${res.status} — skipping.`);
      return [];
    }

    const xml = await res.text();
    const parsed = parseFeed(xml, feed);
    console.log(`[OK] ${feed.name}: ${parsed.length} GTA VI articles found.`);
    return parsed;
  } catch (err) {
    console.warn(`[WARN] ${feed.name} failed (${err.message}) — skipping.`);
    return [];
  }
}

async function main() {
  const allResults = await Promise.all(FEEDS.map(fetchWithRetry));
  const combined = allResults.flat().sort((a, b) => b._ts - a._ts);

  const seen = new Set();
  const liveArticles = [];
  for (const item of combined) {
    if (seen.has(item._key)) continue;
    seen.add(item._key);
    const { _ts, _key, ...cleanItem } = item;
    liveArticles.push(cleanItem);
    if (liveArticles.length >= 8) break;
  }

  if (liveArticles.length === 0) {
    console.log('No live articles fetched this run; keeping existing news.json untouched.');
    return;
  }

  liveArticles[0].featured = true;
  liveArticles[0].tag = liveArticles[0].category === 'patch' ? 'LATEST PATCH' : 'BREAKING';

  let pinnedGuides = [];
  if (fs.existsSync('news.json')) {
    try {
      const existing = JSON.parse(fs.readFileSync('news.json', 'utf8'));
      if (Array.isArray(existing)) {
        pinnedGuides = existing
          .filter((item) => PINNED_GUIDE_IDS.has(item.id))
          .map((item) => ({ ...item, featured: false }));
      }
    } catch (_) {}
  }

  const finalNews = [...liveArticles, ...pinnedGuides];
  fs.writeFileSync('news.json', `${JSON.stringify(finalNews, null, 2)}\n`, 'utf8');
  console.log(`Updated news.json with ${liveArticles.length} live articles + ${pinnedGuides.length} guides.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
