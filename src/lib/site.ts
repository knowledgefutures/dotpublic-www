// Everything the templates know about the collection: records by id, the routes they
// make in each language, translations, interface strings, Markdown and images.

import { readFileSync } from "node:fs";
import { Marked } from "marked";
import type {
  Asset,
  CollectionData,
  DocType,
  HistoryEntry,
  NewsItem,
  Page,
  Person,
  RawRecord,
  Section,
  SiteSettings,
  Standard,
  TypeMap,
  TypeName,
} from "./types.ts";
import { DEFAULT_STRINGS, type StringKey } from "./strings.ts";
import { IMAGE_WIDTHS } from "./image-widths.ts";

export const data: CollectionData = JSON.parse(readFileSync(".collection/data.json", "utf8"));

export const SITE_URL = (process.env.SITE_URL ?? "https://dotpublic.org").replace(/\/$/, "");
export const UNDERLAY_WEB = data.source.api.replace(/\/api$/, "");
export const DEFAULT_LOCALE = "en";

// ── Records ───────────────────────────────────────────────────────────────────────

const byKey = new Map<string, RawRecord>(data.records.map((r) => [`${r.type}/${r.id}`, r]));

export function get<T extends TypeName>(type: T, id: string | undefined): TypeMap[T] | undefined {
  return id ? (byKey.get(`${type}/${id}`)?.data as TypeMap[T] | undefined) : undefined;
}
export function must<T extends TypeName>(type: T, id: string): TypeMap[T] {
  const r = get(type, id);
  if (!r) throw new Error(`${type}/${id} not found`);
  return r;
}
export function all<T extends TypeName>(type: T): { id: string; data: TypeMap[T] }[] {
  return data.records
    .filter((r) => r.type === type)
    .map((r) => ({ id: r.id, data: r.data as TypeMap[T] }));
}
export const hashOf = (type: string, id: string) => {
  const h = data.history[`${type}/${id}`];
  return h?.[h.length - 1]?.hash ?? byKey.get(`${type}/${id}`)?.hash ?? null;
};
export const historyOf = (type: string, id: string): HistoryEntry[] =>
  data.history[`${type}/${id}`] ?? [];

// ── Languages ─────────────────────────────────────────────────────────────────────

export const sites = all("SiteSettings");
export const locales = [...new Set(sites.map((s) => s.data.locale))].sort((a, b) =>
  a === DEFAULT_LOCALE ? -1 : b === DEFAULT_LOCALE ? 1 : 0,
);
export const siteFor = (locale: string): SiteSettings =>
  sites.find((s) => s.data.locale === locale)?.data ??
  must("SiteSettings", `site@${DEFAULT_LOCALE}`);
export const siteIdFor = (locale: string) =>
  sites.find((s) => s.data.locale === locale)?.id ?? `site@${DEFAULT_LOCALE}`;
export const languages = (): NonNullable<SiteSettings["languages"]> =>
  siteFor(DEFAULT_LOCALE).languages ?? locales.map((l) => ({ locale: l, label: l }));

/** An interface string in this language, else English from the collection, else the built-in default. */
export function t(locale: string, key: StringKey): string {
  return (
    siteFor(locale).strings?.[key] ?? siteFor(DEFAULT_LOCALE).strings?.[key] ?? DEFAULT_STRINGS[key]
  );
}
/** Whether a string had to fall back to another language, so the page can mark it with lang. */
export const stringLocale = (locale: string, key: StringKey) =>
  siteFor(locale).strings?.[key] ? locale : DEFAULT_LOCALE;

export const localized = (m: Record<string, string> | undefined, locale: string) =>
  m?.[locale] ?? m?.[DEFAULT_LOCALE];

export const withLocale = (locale: string, route: string) =>
  locale === DEFAULT_LOCALE ? route : `/${locale}${route === "/" ? "/" : route}`;

const dateFormats = new Map<string, Intl.DateTimeFormat>();
export function formatDate(iso: string | undefined, locale: string) {
  if (!iso) return "";
  // dotPublic is in Ireland and the UK: English dates read "30 September 2026".
  const f =
    dateFormats.get(locale) ??
    new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  dateFormats.set(locale, f);
  return f.format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
}

// ── Routes ────────────────────────────────────────────────────────────────────────

export type Route =
  | {
      kind: "page";
      path: string;
      locale: string;
      type: "Page";
      id: string;
      group: string;
      page: Page;
    }
  | {
      kind: "standard";
      path: string;
      locale: string;
      type: "Standard";
      id: string;
      group: string;
      standard: Standard;
    }
  | {
      kind: "news";
      path: string;
      locale: string;
      type: "NewsItem";
      id: string;
      group: string;
      item: NewsItem;
    }
  | {
      kind: "category";
      path: string;
      locale: string;
      type: "Page";
      id: string;
      group: string;
      page: Page;
      category: "news" | "voices";
    }
  | {
      kind: "history";
      path: string;
      locale: string;
      type: DocType;
      id: string;
      group: string;
      of: string;
      title: string;
    };

const groupOf = (id: string, d: { translationOf?: string }) => d.translationOf ?? id;

function buildRoutes(): Route[] {
  const routes: Route[] = [];
  for (const { id, data: page } of all("Page")) {
    routes.push({
      kind: "page",
      path: withLocale(page.locale, page.route),
      locale: page.locale,
      type: "Page",
      id,
      group: groupOf(id, page),
      page,
    });
  }
  for (const { id, data: s } of all("Standard")) {
    routes.push({
      kind: "standard",
      path: withLocale(s.locale, `/standards/${s.slug}/`),
      locale: s.locale,
      type: "Standard",
      id,
      group: groupOf(id, s),
      standard: s,
    });
  }
  for (const { id, data: n } of all("NewsItem")) {
    routes.push({
      kind: "news",
      path: withLocale(n.locale, `/news/${n.slug}/`),
      locale: n.locale,
      type: "NewsItem",
      id,
      group: groupOf(id, n),
      item: n,
    });
  }
  // A listing for each news category that has stories in that language.
  for (const r of [...routes]) {
    if (r.kind !== "page" || r.page.route !== "/news/") continue;
    for (const c of siteFor(r.locale).newsCategories ?? []) {
      if (
        !routes.some(
          (n) => n.kind === "news" && n.locale === r.locale && n.item.category === c.slug,
        )
      )
        continue;
      routes.push({
        kind: "category",
        path: withLocale(r.locale, `/news/${c.slug}/`),
        locale: r.locale,
        type: "Page",
        id: r.id,
        group: `news-${c.slug}`,
        page: r.page,
        category: c.slug,
      });
    }
  }
  for (const r of [...routes]) {
    if (r.kind === "category" || r.kind === "history") continue;
    const title =
      r.kind === "standard" ? r.standard.name : r.kind === "news" ? r.item.title : r.page.title;
    routes.push({
      kind: "history",
      path: `${r.path}history/`,
      locale: r.locale,
      type: r.type,
      id: r.id,
      group: `history:${r.group}`,
      of: r.path,
      title,
    });
  }
  return routes;
}

let routeCache: Route[] | undefined;
export const routes = () => (routeCache ??= buildRoutes());
const pathSet = () => new Set(routes().map((r) => r.path));

export const routeFor = (type: string, id: string) =>
  routes().find(
    (r) => r.kind !== "history" && r.kind !== "category" && r.type === type && r.id === id,
  );

/** The same page in each language: its translation where there is one. */
export function alternates(
  route: Route,
): { locale: string; label: string; path: string; exists: boolean }[] {
  return languages().map((l) => {
    const match = routes().find(
      (r) => r.group === route.group && r.locale === l.locale && r.kind === route.kind,
    );
    return {
      locale: l.locale,
      label: l.label,
      path: match?.path ?? withLocale(l.locale, "/"),
      exists: !!match,
    };
  });
}

export function newsIn(locale: string) {
  return routes()
    .filter((r): r is Extract<Route, { kind: "news" }> => r.kind === "news" && r.locale === locale)
    .sort(
      (a, b) =>
        (b.item.date ?? "").localeCompare(a.item.date ?? "") ||
        a.item.title.localeCompare(b.item.title),
    );
}

export function standardsIn(locale: string) {
  return routes()
    .filter(
      (r): r is Extract<Route, { kind: "standard" }> =>
        r.kind === "standard" && r.locale === locale,
    )
    .sort((a, b) => a.standard.order - b.standard.order);
}

export const sectionsOf = (page: Page) =>
  page.sections.map((id) => ({ id, section: must("Section", id) as Section }));

// ── Links ─────────────────────────────────────────────────────────────────────────

const brokenLinks = new Set<string>();
export const reportBrokenLinks = () => [...brokenLinks];
/** Open Collective's donate button, as the live site shows it, copied here (public/img). */
export const DONATE_BUTTON = "/img/opencollective-donate-blue@2x.png";
const SELF_HOSTED: Record<string, { src: string; width: number; height: number }> = {
  "https://opencollective.com/dotpublic/donate/button@2x.png?color=blue": { src: DONATE_BUTTON, width: 240, height: 39 },
};
const externalImages = new Set<string>();
export const reportExternalImages = () => [...externalImages];

/**
 * An internal link as the built site serves it: with a trailing slash, and, when the
 * language has no such page, pointing at the English one (the live site linked ga/es
 * readers to policy pages that only exist in English).
 */
export function resolveHref(href: string, from: string): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const [pathAndQuery = "", hash] = href.split("#");
  const path = pathAndQuery.split("?")[0] ?? "";
  if (/\.[a-z0-9]+$/i.test(path)) return href; // a file
  const withSlash = path.endsWith("/") ? path : `${path}/`;
  const paths = pathSet();
  let target = withSlash;
  if (!paths.has(target)) {
    const unprefixed = target.replace(/^\/(ga|es|[a-z]{2,3}(-[A-Za-z0-9]+)?)(?=\/)/, "") || "/";
    if (paths.has(unprefixed)) target = unprefixed;
    else if (paths.has(redirects[target] ?? "")) target = redirects[target]!;
    else brokenLinks.add(`${href} (on ${from})`);
  }
  return hash ? `${target}#${hash}` : target;
}

/** Old paths the live site linked to, and where they live now. */
export const redirects: Record<string, string> = Object.fromEntries(
  ["", "/ga", "/es"].map((p) => [
    `${p}/standards/responsbility-to-the-future/`,
    `${p}/standards/responsibility-to-the-future/`,
  ]),
);

// ── Markdown ──────────────────────────────────────────────────────────────────────

export function markdown(src: string | undefined, from: string, inline = false): string {
  if (!src) return "";
  const m = new Marked({
    gfm: true,
    renderer: {
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const target = resolveHref(href, from);
        const external = /^https?:/.test(target);
        return `<a href="${escapeAttr(target)}"${title ? ` title="${escapeAttr(title)}"` : ""}${external ? ' rel="noopener"' : ""}>${text}</a>`;
      },
      // Content is text; raw HTML in a record is shown, not run.
      html({ text }) {
        return escapeHtml(text);
      },
      // The site loads nothing from other sites (standards.md §Privacy). An image in content
      // that lives elsewhere is served from a copy here if there is one, and otherwise
      // shows as its alt text (inside its link, if it has one).
      image({ href, text }) {
        const local = SELF_HOSTED[href];
        if (local) return `<img src="${local.src}" width="${local.width}" height="${local.height}" alt="${escapeAttr(text)}">`;
        if (/^(https?:)?\/\//.test(href)) {
          externalImages.add(`${href} (on ${from})`);
          return `<span class="external-image">${escapeHtml(text || href)}</span>`;
        }
        return `<img src="${escapeAttr(href)}" alt="${escapeAttr(text)}" loading="lazy">`;
      },
    },
  });
  return (inline ? m.parseInline(src) : m.parse(src)) as string;
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => escapeHtml(s).replace(/"/g, "&quot;");

// ── Images ────────────────────────────────────────────────────────────────────────

export const imageBase = (asset: Asset) => `/media/${asset.file.$file.slice(7, 19)}`;
export const variantWidths = (asset: Asset) => {
  const max = asset.width ?? 960;
  const ws = IMAGE_WIDTHS.filter((w) => w <= max);
  return ws.length ? ws : [max];
};
const fallbackExt = (asset: Asset) => (asset.mediaType === "image/jpeg" ? "jpg" : "png");

export type Picture = {
  sources: { type: string; srcset: string }[];
  src: string;
  width: number;
  height: number;
  alt: string;
  altLang: string;
  svg: boolean;
};

/** A responsive picture for an image shown `display` CSS pixels wide (2x for dense screens). */
export function picture(
  assetId: string | undefined,
  display: number,
  locale: string,
  altOverride?: string,
): Picture | undefined {
  const asset = get("Asset", assetId);
  if (!asset) return undefined;
  const alt = altOverride ?? localized(asset.alt, locale) ?? "";
  const altLang = altOverride || asset.alt[locale] ? locale : DEFAULT_LOCALE;
  const ratio = asset.width && asset.height ? asset.height / asset.width : 1;
  if (asset.mediaType === "image/svg+xml") {
    return {
      sources: [],
      src: asset.path,
      width: display,
      height: Math.round(display * ratio),
      alt,
      altLang,
      svg: true,
    };
  }
  const widths = variantWidths(asset);
  const fit = widths.filter((w) => w <= display * 2);
  const use = fit.length ? fit : [widths[0]!];
  const base = imageBase(asset);
  const srcset = (ext: string) => use.map((w) => `${base}-${w}.${ext} ${w}w`).join(", ");
  const sizes = use[use.length - 1]!;
  return {
    sources: [
      { type: "image/avif", srcset: srcset("avif") },
      { type: "image/webp", srcset: srcset("webp") },
    ],
    src: `${base}-${sizes}.${fallbackExt(asset)}`,
    width: display,
    height: Math.round(display * ratio),
    alt,
    altLang,
    svg: false,
  };
}

// ── Underlay links ────────────────────────────────────────────────────────────────

const bare = (semver: string) => semver.replace(/^v/, "");
export const recordUrl = (type: string, id: string, semver = data.version.semver) =>
  data.source.local
    ? null
    : `${UNDERLAY_WEB}/${data.source.collection}/v/${bare(semver)}/records/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;
export const versionUrl = (semver = data.version.semver) =>
  data.source.local ? null : `${UNDERLAY_WEB}/${data.source.collection}/v/${bare(semver)}`;
export const collectionUrl = () => `${UNDERLAY_WEB}/${data.source.collection}`;
export const compareUrl = (from: string, to: string) =>
  `${UNDERLAY_WEB}/${data.source.collection}/versions/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

export type { Person };
