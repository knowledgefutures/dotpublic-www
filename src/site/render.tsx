/** @jsxImportSource hono/jsx */
// Path → response, for the public site and the admin preview. Pure apart from `history`,
// which the caller supplies (it reads D1).

import type { HistoryEntry } from "./history.ts";
import type { Route } from "./model.ts";
import { Layout } from "./views/layout.tsx";
import {
  HistoryView,
  Listing,
  NewsView,
  NotFound,
  PageView,
  StandardView,
} from "./views/pages.tsx";
import { recordUrl } from "./views/parts.tsx";
import type { Ctx } from "./views/types.ts";

export type Rendered =
  | { kind: "html"; status: 200 | 404; html: string }
  | { kind: "text"; type: string; body: string }
  | { kind: "redirect"; location: string };

export async function render(
  ctx: Ctx,
  path: string,
  history: (route: Extract<Route, { kind: "history" }>) => Promise<HistoryEntry[]>,
  opts: { indexable: boolean },
): Promise<Rendered> {
  const { site } = ctx;
  if (path === "/robots.txt") {
    return {
      kind: "text",
      type: "text/plain; charset=utf-8",
      body: opts.indexable
        ? `User-agent: *\nAllow: /\n\nSitemap: ${ctx.canonical}/sitemap.xml\n`
        : "User-agent: *\nDisallow: /\n",
    };
  }
  if (path === "/sitemap.xml")
    return { kind: "text", type: "application/xml; charset=utf-8", body: sitemap(ctx) };
  const feed = path.match(/^(?:\/([a-z]{2,3}(?:-[A-Za-z0-9]+)?))?\/(news|media)\/feed\.xml$/);
  if (feed && site.locales.includes(feed[1] ?? "en"))
    return {
      kind: "text",
      type: "application/rss+xml; charset=utf-8",
      body: rss(ctx, feed[1] ?? "en", feed[2] === "news"),
    };

  const route = site.route(path);
  if (!route) {
    const moved = site.moved(path);
    // Only ever to a path on this site: a route like //example.com/ would leave it.
    if (moved && /^\/(?![/\\])/.test(moved)) return { kind: "redirect", location: moved };
    const locale = site.localeOf(path);
    return {
      kind: "html",
      status: 404,
      html: page(
        ctx,
        undefined,
        locale,
        path,
        site.t(locale, "notFoundTitle"),
        <NotFound ctx={ctx} locale={locale} />,
        { noindex: true },
      ),
    };
  }
  switch (route.kind) {
    case "page":
      return ok(
        page(
          ctx,
          route,
          route.locale,
          path,
          route.page.title,
          <PageView ctx={ctx} route={route} />,
          { description: route.page.description, jsonLd: jsonLd(ctx, route) },
        ),
      );
    case "category":
      return ok(
        page(
          ctx,
          route,
          route.locale,
          path,
          route.page.title,
          <Listing ctx={ctx} route={route} />,
          {},
        ),
      );
    case "standard":
      return ok(
        page(
          ctx,
          route,
          route.locale,
          path,
          route.standard.name,
          <StandardView ctx={ctx} route={route} />,
          { description: route.standard.summary, jsonLd: jsonLd(ctx, route) },
        ),
      );
    case "news":
      return ok(
        page(
          ctx,
          route,
          route.locale,
          path,
          route.item.title,
          <NewsView ctx={ctx} route={route} />,
          { description: route.item.summary ?? route.item.standfirst, jsonLd: jsonLd(ctx, route) },
        ),
      );
    case "history":
      return ok(
        page(
          ctx,
          route,
          route.locale,
          path,
          `${site.t(route.locale, "history")}: ${route.title}`,
          <HistoryView ctx={ctx} route={route} entries={await history(route)} />,
          { noindex: true },
        ),
      );
  }
}

const ok = (html: string): Rendered => ({ kind: "html", status: 200, html });

function page(
  ctx: Ctx,
  route: Route | undefined,
  locale: string,
  path: string,
  title: string,
  body: any,
  o: {
    description?: string | undefined;
    jsonLd?: Record<string, unknown> | undefined;
    noindex?: boolean;
  },
) {
  return (
    "<!doctype html>" +
    (
      <Layout
        ctx={ctx}
        route={route}
        locale={locale}
        path={path}
        title={title}
        description={o.description}
        jsonLd={o.jsonLd}
        noindex={o.noindex ?? false}
      >
        {body}
      </Layout>
    ).toString()
  );
}

/** schema.org JSON-LD, with the record the page is built from as `isBasedOn` (standards.md §Interoperability). */
function jsonLd(ctx: Ctx, route: Extract<Route, { kind: "page" | "standard" | "news" }>) {
  const url = ctx.canonical + route.path;
  const basedOn = recordUrl(ctx, route.type, route.id) ?? undefined;
  const publisher = {
    "@type": "Organization",
    name: ctx.site.settings(route.locale).siteName,
    url: ctx.canonical,
  };
  if (route.kind === "news") {
    const n = route.item;
    const author = n.author?.name ?? ctx.site.get("Person", n.author?.person)?.name;
    return {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline: n.title,
      inLanguage: route.locale,
      url,
      datePublished: n.date,
      dateModified: n.provenance.updated ?? n.date,
      ...(author ? { author: { "@type": "Person", name: author } } : {}),
      publisher,
      isBasedOn: basedOn,
    };
  }
  const doc = route.kind === "standard" ? route.standard : route.page;
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: route.kind === "standard" ? route.standard.name : route.page.title,
    inLanguage: route.locale,
    url,
    dateModified: doc.provenance.updated,
    ...(doc.provenance.editedByName
      ? { editor: { "@type": "Person", name: doc.provenance.editedByName } }
      : {}),
    publisher,
    isBasedOn: basedOn,
  };
}

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function sitemap(ctx: Ctx) {
  const urls = ctx.site.routes
    .filter(
      (r): r is Extract<Route, { kind: "page" | "standard" | "news" | "category" }> =>
        r.kind !== "history",
    )
    .map((r) => {
      const alts = ctx.site
        .alternates(r)
        .filter((a) => a.exists)
        .map(
          (a) =>
            `<xhtml:link rel="alternate" hreflang="${xml(a.locale)}" href="${xml(ctx.canonical + a.path)}"/>`,
        )
        .join("");
      const updated =
        r.kind === "standard"
          ? r.standard.provenance.updated
          : r.kind === "news"
            ? r.item.provenance.updated
            : r.page.provenance.updated;
      return `<url><loc>${xml(ctx.canonical + r.path)}</loc>${updated ? `<lastmod>${xml(updated)}</lastmod>` : ""}${alts}</url>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
}

function rss(ctx: Ctx, locale: string, news: boolean) {
  const { site } = ctx;
  const settings = site.settings(locale);
  const labels = Object.fromEntries((settings.newsCategories ?? []).map((c) => [c.slug, c.label]));
  const base = locale === "en" ? "" : `/${locale}`;
  const self = `${ctx.canonical}${base}/${news ? "news" : "media"}/feed.xml`;
  const items = (news ? site.news(locale) : []).map(
    (n) =>
      `<item><title>${xml(n.item.title)}</title><link>${xml(ctx.canonical + n.path)}</link><guid isPermaLink="true">${xml(ctx.canonical + n.path)}</guid>` +
      (n.item.date
        ? `<pubDate>${new Date(`${n.item.date}T00:00:00Z`).toUTCString()}</pubDate>`
        : "") +
      `<dc:subject>${xml(labels[n.item.category] ?? n.item.category)}</dc:subject>` +
      (n.item.summary ? `<description>${xml(n.item.summary)}</description>` : "") +
      `</item>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
<title>${xml(`${settings.siteName} — ${news ? "News" : "Media releases"}`)}</title><link>${xml(`${ctx.canonical}${base}/${news ? "news" : "media"}/`)}</link>
<description>Researching civic digital standards for the public internet</description><language>${locale}</language>
<atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/>
${items.join("\n")}
</channel></rss>
`;
}
