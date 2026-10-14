// RSS feeds, as the live site had them: news per language, and media releases.

import { escapeHtml, newsIn, SITE_URL, siteFor, withLocale } from "./site.ts";

const xml = (s: string) => escapeHtml(s).replace(/"/g, "&quot;");

export function newsFeed(locale: string, category?: "news" | "voices") {
  const site = siteFor(locale);
  const labels = Object.fromEntries((site.newsCategories ?? []).map((c) => [c.slug, c.label]));
  const self = `${SITE_URL}${withLocale(locale, "/news/")}feed.xml`;
  const items = newsIn(locale).filter((n) => !category || n.item.category === category);
  return rss({
    title: `${site.siteName} — News`,
    link: `${SITE_URL}${withLocale(locale, "/news/")}`,
    self,
    locale,
    items: items.map((n) => ({
      title: n.item.title,
      link: SITE_URL + n.path,
      date: n.item.date,
      subject: labels[n.item.category] ?? n.item.category,
      description: n.item.summary ?? n.item.standfirst,
    })),
  });
}

export function mediaFeed() {
  return rss({
    title: `${siteFor("en").siteName} — Media releases`,
    link: `${SITE_URL}/media/`,
    self: `${SITE_URL}/media/feed.xml`,
    locale: "en",
    items: [],
  });
}

function rss(f: {
  title: string;
  link: string;
  self: string;
  locale: string;
  items: {
    title: string;
    link: string;
    date?: string | undefined;
    subject?: string;
    description?: string | undefined;
  }[];
}) {
  const items = f.items
    .map(
      (i) => `    <item>
      <title>${xml(i.title)}</title>
      <link>${xml(i.link)}</link>
      <guid isPermaLink="true">${xml(i.link)}</guid>
${i.date ? `      <pubDate>${new Date(`${i.date}T00:00:00Z`).toUTCString()}</pubDate>\n` : ""}${i.subject ? `      <dc:subject>${xml(i.subject)}</dc:subject>\n` : ""}${i.description ? `      <description>${xml(i.description)}</description>\n` : ""}    </item>`,
    )
    .join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xml(f.title)}</title>
    <link>${xml(f.link)}</link>
    <description>Researching civic digital standards for the public internet</description>
    <language>${f.locale}</language>
    <atom:link href="${xml(f.self)}" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;
  return new Response(body, { headers: { "content-type": "application/rss+xml; charset=utf-8" } });
}
