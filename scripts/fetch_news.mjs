import fs from 'node:fs';

const RSS_URL =
  'https://news.google.com/rss/search?q=(%22GTA+6%22+OR+%22GTA+VI%22+OR+%22Grand+Theft+Auto+VI%22)+when:14d&hl=en-US&gl=US&ceid=US:en';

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
    .replace(/&#39;|&apos;/g, "'")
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

function formatDate(pubDate) {
  const d = new Date(pubDate);
  if (Number.isNaN(d.getTime())) {
    return new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
  }
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

function parseItems(xml) {
  const items = [];
  const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  const seenTitles = new Set();

  for (const block of itemMatches) {
    const rawTitle = decodeEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
    const pubDate = decodeEntities(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '');
    const source = decodeEntities(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '');

    if (!rawTitle) continue;

    // إزالة اسم المصدر من نهاية العنوان ليبقى العنوان نظيفاً
    let cleanTitle = rawTitle;
    if (source && cleanTitle.endsWith(` - ${source}`)) {
      cleanTitle = cleanTitle.slice(0, -(` - ${source}`).length).trim();
    } else {
      const idx = cleanTitle.lastIndexOf(' - ');
      if (idx > 25) cleanTitle = cleanTitle.slice(0, idx).trim();
    }

    const normKey = cleanTitle.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 45);
    if (!normKey || seenTitles.has(normKey)) continue;
    seenTitles.add(normKey);

    const { category, tag } = classifyArticle(cleanTitle);
    const formattedDate = formatDate(pubDate);
    const sourceLabel = source || 'Gaming Press';

    items.push({
      id: `live_${normKey.slice(0, 16)}`,
      title: cleanTitle,
      category,
      date: formattedDate,
      readTime: '2 min read',
      featured: false,
      tag,
      summary: `${cleanTitle}. Reported by ${sourceLabel} on ${formattedDate}.`,
      bullets: [
        `Source: ${sourceLabel}`,
        `Published: ${formattedDate}`,
        'Automatically synced live to your Leonida Companion news feed.',
      ],
      body: `${cleanTitle}\n\nLatest Grand Theft Auto VI coverage reported by ${sourceLabel} (${formattedDate}). Check back regularly as our live feed updates automatically every 6 hours with the newest patches, Rockstar announcements, tips, and community discoveries across Leonida.`,
    });

    if (items.length >= 8) break;
  }

  if (items.length > 0) {
    items[0].featured = true;
    items[0].tag = items[0].category === 'patch' ? 'LATEST PATCH' : 'BREAKING';
  }

  return items;
}

async function main() {
  const res = await fetch(RSS_URL, {
    headers: { 'User-Agent': 'GTA6-Guide-NewsBot/1.0' },
  });
  if (!res.ok) throw new Error(`RSS fetch failed: ${res.status}`);

  const xml = await res.text();
  const liveArticles = parseItems(xml);

  if (liveArticles.length === 0) {
    console.log('No live articles parsed; keeping existing news.json untouched.');
    return;
  }

  // الحفاظ على مقالات الأدلة الأساسية المثبتة من news.json الحالي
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
