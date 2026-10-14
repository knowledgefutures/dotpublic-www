// schema.org JSON-LD for each page (standards.md §Interoperability), with the record the
// page is built from as `isBasedOn`.

import { get, recordUrl, SITE_URL, siteFor, type Route } from "./site.ts";

const publisher = (locale: string) => ({
  "@type": "Organization",
  name: siteFor(locale).siteName,
  url: SITE_URL,
  logo: `${SITE_URL}/img/logo.png`,
});

export function jsonLdFor(route: Route): Record<string, unknown> | undefined {
  if (route.kind === "history") return undefined;
  const url = SITE_URL + route.path;
  const basedOn = recordUrl(route.type, route.id) ?? undefined;
  if (route.kind === "news") {
    const n = route.item;
    const person = get("Person", n.author?.person);
    return {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline: n.title,
      inLanguage: route.locale,
      url,
      datePublished: n.date,
      dateModified: n.provenance.updated ?? n.date,
      ...(n.author?.name || person
        ? { author: { "@type": "Person", name: n.author?.name ?? person?.name } }
        : {}),
      publisher: publisher(route.locale),
      ...(basedOn ? { isBasedOn: basedOn } : {}),
    };
  }
  const doc = route.kind === "standard" ? route.standard : route.page;
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: route.kind === "standard" ? route.standard.name : route.page.title,
    inLanguage: route.locale,
    url,
    ...(doc.provenance.updated ? { dateModified: doc.provenance.updated } : {}),
    ...(doc.provenance.editedByName
      ? { editor: { "@type": "Person", name: doc.provenance.editedByName } }
      : {}),
    publisher: publisher(route.locale),
    ...(basedOn ? { isBasedOn: basedOn } : {}),
  };
}
