// Everything the public pages know, built from one set of records: the published head, or
// the head with an editor's drafts on top (the admin preview). Plain data in, plain
// functions out; no I/O, so it's built once per version per isolate and tested offline.

import { Marked } from "marked";
import { assetHash } from "../shared/asset-ref.ts";
import { DEFAULT_STRINGS, type StringKey } from "../shared/strings.ts";
import type {
  Asset,
  Link,
  NewsItem,
  Page,
  Section,
  SiteSettings,
  Standard,
  TypeMap,
  TypeName,
} from "../shared/types.ts";

export const DEFAULT_LOCALE = "en";
export const IMAGE_WIDTHS = [80, 160, 240, 320, 480, 640, 960, 1280];
/**
 * Variants are made once and cached for good, so a change to how they're made is a new
 * name: `320.v2.png`. v2 (2026-11-24): PNGs lossless (v1's were cut to 256 colours) and
 * AVIF at a higher quality.
 */
export const VARIANT = "v2";
/** Flat graphics (logos, diagrams): resized as lossless PNG, since lossy formats blur text. */
export const isGraphic = (mediaType: string | undefined) =>
  mediaType === "image/png" || mediaType === "image/gif";

/** A record; `pushed` is whether this text of it is in the Underlay head. */
export type Rec = {
  type: string;
  id: string;
  data: Record<string, unknown>;
  hash?: string;
  pushed?: boolean;
};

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
      category: string;
    }
  | {
      kind: "history";
      path: string;
      locale: string;
      type: string;
      id: string;
      group: string;
      of: string;
      title: string;
    };

export type Picture = {
  sources: { type: string; srcset: string }[];
  src: string;
  width: number;
  height: number;
  alt: string;
  altLang: string | undefined;
};

/** Old paths the earlier site linked to, and where they live now. */
const MOVED: Record<string, string> = {
  "/standards/responsbility-to-the-future/": "/standards/responsibility-to-the-future/",
  "/gender_equality-plan/": "/gender-equality-plan/",
  // The earlier site's Spanish post, imported as the translation of the marketplace piece.
  "/news/El-Mercado-No-Es-La-Plaza-Del-Puebla/": "/news/the-marketplace-is-not-the-town-square/",
  // Retired from the standards in 2026-11 (dotPublic now has five): their old addresses go
  // to the standards page.
  "/standards/accessibility/": "/standards/",
  "/standards/ai-and-automation-disclosure/": "/standards/",
  "/standards/interoperability/": "/standards/",
  "/standards/provenance/": "/standards/",
  "/standards/security/": "/standards/",
  // KF's About this site page, folded into the Terms by dotPublic (2026-12-03).
  "/about-this-site/": "/terms-of-use/#15-about-this-website-platform",
};

export const withLocale = (locale: string, route: string) =>
  locale === DEFAULT_LOCALE ? route : `/${locale}${route}`;
const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => escapeHtml(s).replace(/"/g, "&quot;");

export class Site {
  private readonly byKey = new Map<string, Rec>();
  readonly routes: Route[];
  private readonly byPath = new Map<string, Route>();
  readonly locales: string[];

  constructor(records: Rec[]) {
    for (const r of records) this.byKey.set(`${r.type}/${r.id}`, r);
    this.locales = [...new Set(this.all("SiteSettings").map((s) => s.data.locale))].sort((a, b) =>
      a === DEFAULT_LOCALE ? -1 : b === DEFAULT_LOCALE ? 1 : a.localeCompare(b),
    );
    this.routes = this.buildRoutes();
    for (const r of this.routes) this.byPath.set(r.path, r);
  }

  // ── Records ────────────────────────────────────────────────────────────────────

  get<T extends TypeName>(type: T, id: string | undefined): TypeMap[T] | undefined {
    return id ? (this.byKey.get(`${type}/${id}`)?.data as TypeMap[T] | undefined) : undefined;
  }
  hash(type: string, id: string) {
    return this.byKey.get(`${type}/${id}`)?.hash ?? null;
  }
  /** Whether the record as published here is in the Underlay head (it isn't until the next push). */
  pushed(type: string, id: string) {
    return this.byKey.get(`${type}/${id}`)?.pushed ?? false;
  }
  all<T extends TypeName>(type: T): { id: string; data: TypeMap[T] }[] {
    const out: { id: string; data: TypeMap[T] }[] = [];
    for (const r of this.byKey.values())
      if (r.type === type) out.push({ id: r.id, data: r.data as TypeMap[T] });
    return out;
  }
  sections(page: Page): { id: string; section: Section }[] {
    return page.sections.flatMap((id) => {
      const section = this.get("Section", id);
      return section ? [{ id, section }] : [];
    });
  }

  // ── Languages and strings ──────────────────────────────────────────────────────

  settings(locale: string): SiteSettings {
    const s =
      this.all("SiteSettings").find((x) => x.data.locale === locale) ??
      this.all("SiteSettings").find((x) => x.data.locale === DEFAULT_LOCALE);
    if (!s) throw new Error("No SiteSettings record");
    return s.data;
  }
  languages(): NonNullable<SiteSettings["languages"]> {
    return (
      this.settings(DEFAULT_LOCALE).languages ?? this.locales.map((l) => ({ locale: l, label: l }))
    );
  }
  /** An interface string in this language, else English from the collection, else the default. */
  t(locale: string, key: StringKey): string {
    return (
      this.settings(locale).strings?.[key] ??
      this.settings(DEFAULT_LOCALE).strings?.[key] ??
      DEFAULT_STRINGS[key]
    );
  }
  /** The language a string is actually in, when it had to fall back. */
  tLang(locale: string, key: StringKey): string | undefined {
    return this.settings(locale).strings?.[key]
      ? undefined
      : locale === DEFAULT_LOCALE
        ? undefined
        : DEFAULT_LOCALE;
  }
  localized(m: Record<string, string> | undefined, locale: string) {
    return m?.[locale] ?? m?.[DEFAULT_LOCALE];
  }
  formatDate(iso: string | undefined, locale: string) {
    if (!iso) return "";
    // dotPublic is in Ireland and the UK: English dates read "30 September 2026".
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
  }

  // ── Routes ─────────────────────────────────────────────────────────────────────

  private buildRoutes(): Route[] {
    const routes: Route[] = [];
    const group = (id: string, d: { translationOf?: string }) => d.translationOf ?? id;
    for (const { id, data } of this.all("Page")) {
      routes.push({
        kind: "page",
        path: withLocale(data.locale, data.route),
        locale: data.locale,
        type: "Page",
        id,
        group: group(id, data),
        page: data,
      });
    }
    for (const { id, data } of this.all("Standard")) {
      routes.push({
        kind: "standard",
        path: withLocale(data.locale, `/standards/${data.slug}/`),
        locale: data.locale,
        type: "Standard",
        id,
        group: group(id, data),
        standard: data,
      });
    }
    for (const { id, data } of this.all("NewsItem")) {
      routes.push({
        kind: "news",
        path: withLocale(data.locale, `/news/${data.slug}/`),
        locale: data.locale,
        type: "NewsItem",
        id,
        group: group(id, data),
        item: data,
      });
    }
    const base = [...routes];
    for (const r of base) {
      if (r.kind !== "page" || r.page.route !== "/news/") continue;
      for (const c of this.settings(r.locale).newsCategories ?? []) {
        if (
          !base.some(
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
    for (const r of base) {
      const title =
        r.kind === "standard"
          ? r.standard.name
          : r.kind === "news"
            ? r.item.title
            : r.kind === "page"
              ? r.page.title
              : "";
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

  route(path: string): Route | undefined {
    return this.byPath.get(path);
  }
  /** The record a page is built from: (type, id) → its route. */
  routeOf(type: string, id: string) {
    return this.routes.find(
      (r) =>
        r.type === type &&
        r.id === id &&
        (r.kind === "page" || r.kind === "standard" || r.kind === "news"),
    );
  }
  /** The same page in each language: its translation where there is one, else that language's home. */
  alternates(route: Route) {
    return this.languages().map((l) => {
      const match = this.routes.find(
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
  news(locale: string, category?: string) {
    return this.routes
      .filter(
        (r): r is Extract<Route, { kind: "news" }> =>
          r.kind === "news" && r.locale === locale && (!category || r.item.category === category),
      )
      .sort(
        (a, b) =>
          (b.item.date ?? "").localeCompare(a.item.date ?? "") ||
          a.item.title.localeCompare(b.item.title),
      );
  }
  standards(locale: string) {
    return this.routes
      .filter(
        (r): r is Extract<Route, { kind: "standard" }> =>
          r.kind === "standard" && r.locale === locale,
      )
      .sort((a, b) => a.standard.order - b.standard.order);
  }

  // ── Links ──────────────────────────────────────────────────────────────────────

  /** Where an old or moved path lives now, if anywhere (for redirects). */
  moved(path: string): string | undefined {
    const p = path.endsWith("/") ? path : `${path}/`;
    if (p !== path && this.byPath.has(p)) return p;
    // Only a language the site has is a prefix: /ga/x/ → /x/, but /faq/ is just a path.
    const prefix = p.match(/^\/([a-z]{2,3}(?:-[A-Za-z0-9]+)?)(?=\/)/);
    const unprefixed = prefix && this.locales.includes(prefix[1]!) ? p.slice(prefix[0].length) : p;
    const old = MOVED[p] ?? MOVED[unprefixed];
    if (old)
      return this.byPath.has(withLocale(this.localeOf(p), old))
        ? withLocale(this.localeOf(p), old)
        : old;
    if (unprefixed !== p && this.byPath.has(unprefixed)) return unprefixed;
    return undefined;
  }
  localeOf(path: string) {
    const m = path.match(/^\/([a-z]{2,3}(?:-[A-Za-z0-9]+)?)\//);
    return m && this.locales.includes(m[1]!) ? m[1]! : DEFAULT_LOCALE;
  }

  /**
   * An internal link as the site serves it: with its trailing slash, and moved to where
   * the page now is (including the English page, when a language lacks it).
   */
  href(href: string): string {
    // Links go to web pages, email, or this site: never `javascript:`, `data:` and the like.
    if (!href.startsWith("/") || href.startsWith("//"))
      return /^(https?:|mailto:|#)/i.test(href.trim()) ? href : "#";
    const [pathAndQuery = "", hash] = href.split("#");
    const path = pathAndQuery.split("?")[0] ?? "";
    if (/\.[a-z0-9]+$/i.test(path)) return href;
    const withSlash = path.endsWith("/") ? path : `${path}/`;
    const target = this.byPath.has(withSlash) ? withSlash : (this.moved(withSlash) ?? withSlash);
    return hash ? `${target}#${hash}` : target;
  }

  // ── Markdown ───────────────────────────────────────────────────────────────────

  private md?: Marked;
  markdown(src: string | undefined, inline = false): string {
    if (!src) return "";
    const site = this;
    this.md ??= new Marked({
      gfm: true,
      renderer: {
        // A function, not an arrow: `this.parser` renders the link text with these same
        // rules (an image inside a link still goes through `image` below).
        link({ href, title, tokens }) {
          const text = this.parser.parseInline(tokens);
          const target = site.href(href);
          return `<a href="${escapeAttr(target)}"${title ? ` title="${escapeAttr(title)}"` : ""}${/^https?:/.test(target) ? ' rel="noopener"' : ""}>${text}</a>`;
        },
        // Content is text: raw HTML in a record is shown, not run.
        html({ text }) {
          return escapeHtml(text);
        },
        // The site loads nothing from other sites (standards.md §Privacy). An image in
        // content served from elsewhere comes from a copy here if there is one, and
        // otherwise shows as its alt text.
        image({ href, text }) {
          const local = SELF_HOSTED[href];
          if (local)
            return `<img src="${local.src}" width="${local.width}" height="${local.height}" alt="${escapeAttr(text)}">`;
          // Only a path on this site: not another site (in any case, or as `/\host`), and not `data:`.
          if (!/^\/(?![/\\])/.test(href))
            return `<span class="external-image">${escapeHtml(text || href)}</span>`;
          return `<img src="${escapeAttr(href)}" alt="${escapeAttr(text)}" loading="lazy">`;
        },
      },
    });
    return (inline ? this.md.parseInline(src) : this.md.parse(src)) as string;
  }

  // ── Images ─────────────────────────────────────────────────────────────────────

  /** A responsive picture for an image shown `display` CSS pixels wide (up to 2x for dense screens). */
  picture(
    assetId: string | undefined,
    display: number,
    locale: string,
    altOverride?: string,
  ): Picture | undefined {
    const asset = this.get("Asset", assetId);
    if (!asset) return undefined;
    const hash = assetHash(asset.file);
    if (!hash) return undefined;
    const alt = altOverride ?? this.localized(asset.alt, locale) ?? "";
    const altLang =
      altOverride || asset.alt[locale] || locale === DEFAULT_LOCALE ? undefined : DEFAULT_LOCALE;
    const ratio = asset.width && asset.height ? asset.height / asset.width : 1;
    const height = Math.round(display * ratio);
    if (asset.mediaType === "image/svg+xml")
      return { sources: [], src: `/files/${hash}`, width: display, height, alt, altLang };
    // Up to twice the shown width, for dense screens: the widths below that, and the first at
    // or above it. A variant is never wider than the original (resizing only scales down),
    // so past the original's width the next size up is the original's own.
    const max = asset.width ?? 1280;
    const need = display * 2;
    const use = IMAGE_WIDTHS.filter((w) => w < need && w < max);
    const top = IMAGE_WIDTHS.find((w) => w >= Math.min(need, max));
    if (top) use.push(top);
    const set = (fmt: string) =>
      use.map((w) => `/media/${hash}/${w}.${VARIANT}.${fmt} ${Math.min(w, max)}w`).join(", ");
    const graphic = isGraphic(asset.mediaType);
    return {
      sources: graphic
        ? [{ type: "image/png", srcset: set("png") }]
        : [
            { type: "image/avif", srcset: set("avif") },
            { type: "image/webp", srcset: set("webp") },
          ],
      src: `/media/${hash}/${use[use.length - 1]}.${VARIANT}.${graphic ? "png" : "jpg"}`,
      width: display,
      height,
      alt,
      altLang,
    };
  }
}

/** Open Collective's donate button, as the earlier site showed it, kept in public/img. */
export const DONATE_BUTTON = "/img/opencollective-donate.png";
const SELF_HOSTED: Record<string, { src: string; width: number; height: number }> = {
  "https://opencollective.com/dotpublic/donate/button@2x.png?color=blue": {
    src: DONATE_BUTTON,
    width: 240,
    height: 39,
  },
};

export type { Asset, Link };
