// Every page in every language, with its translations as alternates. History pages are
// left out (they're noindex).
import { alternates, routes, SITE_URL } from "../lib/site.ts";

export function GET() {
  const pages = routes().filter((r) => r.kind !== "history");
  const urls = pages
    .map((r) => {
      const alts = alternates(r)
        .filter((a) => a.exists)
        .map(
          (a) =>
            `    <xhtml:link rel="alternate" hreflang="${a.locale}" href="${SITE_URL}${a.path}"/>`,
        )
        .join("\n");
      const updated =
        r.kind === "standard"
          ? r.standard.provenance.updated
          : r.kind === "news"
            ? r.item.provenance.updated
            : r.page.provenance.updated;
      return `  <url>\n    <loc>${SITE_URL}${r.path}</loc>\n${updated ? `    <lastmod>${updated}</lastmod>\n` : ""}${alts}\n  </url>`;
    })
    .join("\n");
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`,
    {
      headers: { "content-type": "application/xml; charset=utf-8" },
    },
  );
}
