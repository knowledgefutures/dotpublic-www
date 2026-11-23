// Turn the dotpublic.org snapshot into collection records.
//
// Usage: node import/extract.ts <snapshot dir> <out dir>   (pnpm import:extract)
//
// Reads <snapshot>/manifest.json and pages/**/index.html (written by import/scrape.py) and
// writes <out>/schemas.json, records.ndjson, files.json (file hash → snapshot path, for
// the push) and report.md (what was found, guessed or fixed).
//
// The extractor is deliberately literal: it keeps the site's own text and order, and only
// splits it into records. Fixes it makes are listed in the report.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as cheerio from "cheerio";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode, Element } from "domhandler";
import { assetRef as fileRef, fileNameOf } from "../src/shared/asset-ref.ts";
import { htmlToMarkdown } from "../src/shared/markdown.ts";
import { schemas, LOCALES, type Locale } from "../src/shared/schema.ts";

const [snapshotDir, outDir] = process.argv.slice(2);
if (!snapshotDir || !outDir) {
  console.error("usage: node import/extract.ts <snapshot dir> <out dir>");
  process.exit(1);
}

type Json = Record<string, unknown>;
type Rec = { id: string; type: keyof typeof schemas; data: Json };

const manifest = JSON.parse(readFileSync(join(snapshotDir, "manifest.json"), "utf8")) as {
  base: string;
  fetched: string;
  pages: Record<string, { sha256: string }>;
  assets: Record<string, { sha256: string; type: string; bytes: number }>;
};

const records = new Map<string, Rec>();
const report: string[] = [];
const fixes: string[] = [];
const files: Record<string, string> = {};

const put = (type: Rec["type"], id: string, data: Json) => {
  const key = `${type}/${id}`;
  if (records.has(key)) throw new Error(`duplicate ${key}`);
  records.set(key, { id, type, data: prune(data) });
};

// Drop undefined, empty strings and empty arrays so records only say what the page said.
function prune<T>(v: T): T {
  if (Array.isArray(v)) return v.map(prune) as T;
  if (v && typeof v === "object") {
    const out: Json = {};
    for (const [k, x] of Object.entries(v as Json)) {
      if (x === undefined || x === "" || (Array.isArray(x) && x.length === 0)) continue;
      if (x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === 0) continue;
      out[k] = prune(x);
    }
    return out as T;
  }
  return v;
}

// ── Markdown ──────────────────────────────────────────────────────────────────────

const md = htmlToMarkdown();
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

// ── Paths and locales ─────────────────────────────────────────────────────────────

const pagePaths = Object.keys(manifest.pages);
const localeOf = (path: string): Locale =>
  path.startsWith("/ga/") ? "ga" : path.startsWith("/es/") ? "es" : "en";
const stripLocale = (path: string) => path.replace(/^\/(ga|es)(?=\/)/, "") || "/";
const withLocale = (l: Locale, route: string) => (l === "en" ? route : `/${l}${route}`);
const keyOf = (route: string) => (route === "/" ? "home" : route.replace(/^\/|\/$/g, ""));
const docId = (key: string, l: Locale) => `${key}@${l}`;
const slugify = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const load = (path: string): CheerioAPI => {
  const file = join(snapshotDir, "pages", path.replace(/^\/|\/$/g, ""), "index.html");
  const $ = cheerio.load(readFileSync(file, "utf8"));
  $("*")
    .contents()
    .filter((_, n) => n.type === "comment")
    .remove();
  return $;
};

const source = (path: string, note?: string) => ({
  url: manifest.base + path,
  retrieved: manifest.fetched,
  sha256: manifest.pages[path]?.sha256,
  note,
});

// ── Assets ────────────────────────────────────────────────────────────────────────

const assetIdOf = (path: string) => path.replace(/^\/img\//, "").replace(/\//g, "-");
const altByAsset = new Map<string, Partial<Record<Locale, string>>>();

function dimensions(buf: Buffer, type: string): { width?: number; height?: number } {
  if (type.includes("png")) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (type.includes("jpeg")) {
    let i = 2;
    while (i < buf.length) {
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  if (type.includes("svg")) {
    const m = buf.toString("utf8").match(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)"/);
    if (m) return { width: Math.round(+m[1]), height: Math.round(+m[2]) };
  }
  return {};
}

const usedAssets = new Set<string>();
const assetRef = (
  src: string | undefined,
  alt: string | undefined,
  l: Locale,
): string | undefined => {
  if (!src || !src.startsWith("/img/")) return undefined;
  if (!manifest.assets[src]) {
    report.push(`- Missing image ${src} (referenced but not in the snapshot)`);
    return undefined;
  }
  const id = assetIdOf(src);
  usedAssets.add(src);
  const alts = altByAsset.get(id) ?? {};
  if (alt && alt.trim() && !alts[l]) alts[l] = squash(alt);
  altByAsset.set(id, alts);
  return id;
};

// ── People ────────────────────────────────────────────────────────────────────────

type PersonDraft = {
  name: string;
  role: Partial<Record<Locale, string>>;
  bio: Partial<Record<Locale, string>>;
  photo?: string;
  groups: { group: string; order: number }[];
};
const people = new Map<string, PersonDraft>();
const normName = (s: string) =>
  squash(s)
    .replace(/^(dr|prof|professor)\.?\s+/i, "")
    .replace(/(,?\s+(obe|mbe|cbe|jd|phd))+$/i, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const personByName = (name: string) =>
  [...people.entries()].find(([, p]) => normName(p.name) === normName(name))?.[0];

function readPeoplePage() {
  const $ = load("/people/");
  let group = "";
  let order = 0;
  $(".people-list")
    .children()
    .each((_, el) => {
      const $el = $(el);
      if (el.tagName === "h2") {
        group = slugify($el.text());
        order = 0;
      }
      $el.find("article.person").each((_, a) => {
        const $a = $(a);
        const id = $a.attr("id")!;
        const name = squash(
          $a.find(".person__name").clone().children(".person__skill").remove().end().text(),
        );
        const skill = squash($a.find(".person__skill").text()).replace(/^[–-]\s*/, "");
        const $img = $a.find("img.person__photo");
        people.set(id, {
          name,
          role: { en: skill },
          bio: { en: md($a.find(".person__bio").html() ?? "") },
          photo: assetRef($img.attr("src"), $img.attr("alt"), "en"),
          groups: [{ group, order: order++ }],
        });
      });
    });
  report.push(`- People: ${people.size} from /people/`);
}

// A ul of "Name – role" items, where every name is a known Person, becomes a people list.
function asPeopleList(
  $: CheerioAPI,
  $ul: Cheerio<Element>,
  l: Locale,
  enEntries?: { person: string }[],
) {
  const items = $ul.children("li").toArray();
  if (items.length === 0) return undefined;
  const entries: { person: string; name?: string; role?: string }[] = [];
  for (const [i, li] of items.entries()) {
    const $li = $(li);
    const raw = squash($li.text());
    const m = raw.match(/^(.+?)\s+[–-]\s+(.+)$/);
    if (!m) return undefined;
    const anchor = $li.find("a[href*='/people/#']").attr("href")?.split("#")[1];
    const person =
      (anchor && people.has(anchor) ? anchor : undefined) ??
      personByName(m[1]) ??
      enEntries?.[i]?.person;
    if (!person) return undefined;
    const p = people.get(person)!;
    const name = squash(m[1]) === p.name ? undefined : squash(m[1]);
    const role = squash(m[2]);
    if (!p.role[l]) p.role[l] = role;
    entries.push({ person, name, role: role === p.role[l] ? undefined : role });
  }
  return entries;
}

// ── Organizations and instruments ─────────────────────────────────────────────────

type OrgDraft = { name: string; url?: string; descriptor?: string; logo?: string };
const orgs = new Map<string, OrgDraft>();
const instruments = new Map<
  string,
  { issuer: string; title: string; url?: string; note?: string }
>();

const orgId = (name: string) => slugify(name.replace(/\s*\(.*?\)\s*/g, " ")) || slugify(name);
const hostOf = (url?: string) => (url ? new URL(url).hostname.replace(/^www\./, "") : undefined);
function addOrg(name: string, url?: string, descriptor?: string): string {
  // The same organisation can be named differently on different pages ("ADAPT" in the
  // standards, "ADAPT Centre" in the footer); its website says it's the same one.
  const host = hostOf(url);
  const id =
    (host && [...orgs.entries()].find(([, o]) => hostOf(o.url) === host)?.[0]) || orgId(name);
  const o = orgs.get(id);
  if (!o) orgs.set(id, { name, url, descriptor });
  else {
    if (!o.url && url) o.url = url;
    if (!o.descriptor && descriptor) o.descriptor = descriptor;
  }
  return id;
}

// ── Pages ─────────────────────────────────────────────────────────────────────────

const provenanceOf = ($: CheerioAPI, path: string) => {
  const items = $(".page-provenance__item")
    .toArray()
    .map((e) => squash($(e).text()));
  const editedByName = items.find((t) => /^Edited by /.test(t))?.replace(/^Edited by /, "");
  const updated = $(".page-provenance time").attr("datetime");
  const collaboration = $(".page-provenance__tag")
    .toArray()
    .map((t) => {
      const [by, task] = squash($(t).text()).split(" · ");
      return { task: task.toLowerCase(), by: by.toLowerCase() };
    });
  return {
    editedBy: editedByName ? personByName(editedByName) : undefined,
    editedByName,
    updated,
    collaboration: collaboration.length ? collaboration : undefined,
    source: source(path),
  };
};

const titleOf = ($: CheerioAPI) =>
  squash($("title").text()).replace(/\s+–\s+(dotPublic|\.public)$/, "");
const contentRoot = ($: CheerioAPI) => {
  const main = $("main .main-column").first();
  return main.length ? main : $("main .page-content").first();
};
const breadcrumbOf = ($: CheerioAPI) =>
  $("nav.breadcrumb a")
    .toArray()
    .map((a) => ({ label: squash($(a).text()), href: $(a).attr("href")! }));
const relatedOf = ($: CheerioAPI) =>
  $(".related-items a")
    .toArray()
    .map((a) => ({ label: squash($(a).text()), href: $(a).attr("href")! }));
const sidebarOf = ($: CheerioAPI) => {
  const $aside = $("aside.sidebar").first();
  if (!$aside.length || $aside.hasClass("detail-sidebar")) return undefined;
  return {
    donate: $aside.find(".donate-button").length > 0,
    about: $aside.find(".info-box").length > 0,
    latestNews: $aside.find(".sidebar-news").length > 0,
  };
};
const layoutOf = ($: CheerioAPI): "sidebar" | "plain" | "wide" =>
  $("main .layout-with-sidebar").length
    ? "sidebar"
    : $("main .page-content--wide").length
      ? "wide"
      : "plain";

// Split a content root into sections at its h1/h2 headings, descending into wrappers
// (div, section) that contain headings. People groups and people lists become people
// sections; everything else is Markdown.
type SectionDraft = {
  heading?: string;
  level?: 1 | 2;
  anchor?: string;
  html: string[];
  peopleCards?: string[];
  peopleList?: Cheerio<Element>;
  after: string[];
};
function splitSections($: CheerioAPI, $root: Cheerio<AnyNode>): SectionDraft[] {
  const out: SectionDraft[] = [{ html: [], after: [] }];
  const cur = () => out[out.length - 1];
  const walk = ($node: Cheerio<AnyNode>) => {
    $node.contents().each((_, n) => {
      if (n.type === "text") {
        if (squash($(n).text()))
          (cur().peopleCards || cur().peopleList ? cur().after : cur().html).push($(n).text());
        return;
      }
      if (n.type !== "tag") return;
      const el = n as Element;
      const $el = $(el);
      if (/^h[12]$/.test(el.tagName)) {
        out.push({
          heading: squash($el.text()),
          level: el.tagName === "h1" ? 1 : 2,
          anchor: $el.attr("id"),
          html: [],
          after: [],
        });
        return;
      }
      if ($el.hasClass("people-group")) {
        cur().peopleCards = $el
          .find("article.person")
          .toArray()
          .map((a) => $(a).attr("id")!);
        return;
      }
      if ((el.tagName === "div" || el.tagName === "section") && $el.find("h1, h2").length) {
        walk($el);
        return;
      }
      if (
        el.tagName === "ul" &&
        !cur().peopleList &&
        !cur().peopleCards &&
        $el.children("li").length &&
        $el.find("a[href*='/people/#']").length + 0 >= 0
      ) {
        // Decided later against the people index; keep the element.
        const lis = $el.children("li").toArray();
        if (lis.every((li) => /\s[–-]\s/.test(squash($(li).text())))) {
          cur().peopleList = $el as Cheerio<Element>;
          return;
        }
      }
      (cur().peopleCards || cur().peopleList ? cur().after : cur().html).push($.html(el));
    });
  };
  walk($root);
  return out.filter(
    (s) => s.heading || s.html.some((h) => squash(cheerio.load(h).text())) || s.peopleCards,
  );
}

// English sections, by page key, so translations line up with them by position.
const enSections = new Map<
  string,
  { id: string; level?: number; entries?: { person: string }[] }[]
>();

function writePage(
  path: string,
  $: CheerioAPI,
  $root: Cheerio<AnyNode>,
  opts: { kind?: string } = {},
) {
  const l = localeOf(path);
  const route = stripLocale(path);
  const key = keyOf(route);
  const id = docId(key, l);
  // The old site's provenance line and related links are page furniture, not content:
  // they're read into fields (provenanceOf, relatedOf), not copied into the text.
  const $content = $root.clone();
  $content.find(".page-provenance, .page-provenance__rule, .related-items").remove();
  const drafts = splitSections($, $content);
  // A translation's sections line up with the English ones when the headings do, level
  // for level. When they don't, the translation is of an earlier English page: its
  // sections stand alone and the page is marked outdated.
  const enAll = enSections.get(key);
  const shape = (ds: { level?: number; heading?: string }[]) =>
    ds.map((d) => d.level ?? 0).join(",");
  const aligned =
    l === "en" ||
    (enAll !== undefined && enAll.length === drafts.length && shape(enAll) === shape(drafts));
  const en = aligned ? enAll : undefined;
  if (!aligned && enAll)
    report.push(
      `- ${path}: ${drafts.length} sections against ${enAll.length} in English, with different headings; marked outdated, sections not linked to the English ones`,
    );
  const sectionIds: string[] = [];
  const mine: { id: string; level?: number; entries?: { person: string }[] }[] = [];
  const used = new Set<string>();
  drafts.forEach((d, i) => {
    let skey: string;
    if (l !== "en" && en?.[i]) skey = en[i].id;
    else {
      skey = d.heading ? slugify(d.heading) || `s${i}` : i === 0 ? "intro" : `s${i}`;
      while (used.has(skey)) skey += "-2";
    }
    used.add(skey);
    const sid = docId(`${key}.${skey}`, l);
    let people:
      | { display: "cards" | "list"; entries: { person: string; name?: string; role?: string }[] }
      | undefined;
    let body = md(d.html.join("\n"));
    if (d.peopleCards)
      people = { display: "cards", entries: d.peopleCards.map((person) => ({ person })) };
    if (d.peopleList) {
      const entries = asPeopleList($, d.peopleList, l, en?.[i]?.entries);
      if (entries) people = { display: "list", entries };
      else body = md([...d.html, $.html(d.peopleList)].join("\n"));
    }
    put("Section", sid, {
      locale: l,
      translationOf: en ? (l === "en" ? undefined : docId(`${key}.${skey}`, "en")) : undefined,
      provenance: provenanceOf($, path),
      page: id,
      order: i,
      heading: d.heading,
      level: d.level,
      anchor: d.anchor,
      body,
      people,
      bodyAfter: people && d.after.length ? md(d.after.join("\n")) : undefined,
    });
    if (!people && d.after.length)
      throw new Error(`${path}: text after a list that isn't a people list`);
    sectionIds.push(sid);
    mine.push({ id: skey, level: d.level, entries: people?.entries });
  });
  if (l === "en") enSections.set(key, mine);
  put("Page", id, {
    locale: l,
    translationOf: l === "en" ? undefined : docId(key, "en"),
    translationStatus: l === "en" ? undefined : aligned ? "current" : "outdated",
    provenance: provenanceOf($, path),
    route,
    title: titleOf($),
    layout: layoutOf($),
    breadcrumb: breadcrumbOf($),
    sections: sectionIds,
    sidebar: sidebarOf($),
    related: relatedOf($),
    ...(opts.kind ? {} : {}),
  });
}

// ── Standards ─────────────────────────────────────────────────────────────────────

// The standards' order is the order the English standards page lists them in (falling back
// to the first subnav seen).
const standardOrder: string[] = [];
function readStandardOrder() {
  if (!pagePaths.includes("/standards/")) return;
  const $ = load("/standards/");
  for (const a of contentRoot($).find("a[href^='/standards/']").toArray()) {
    const slug = stripLocale($(a).attr("href")!).split("/")[2];
    if (slug && !standardOrder.includes(slug)) standardOrder.push(slug);
  }
}

/** A paragraph that is all bold: the old layout's summary, or the new layout's "What this means in practice:" label. */
const allBold = ($: CheerioAPI, el: Element | undefined) => {
  const $el = $(el);
  return (
    !!el &&
    $el.is("p") &&
    $el.children("strong").length === 1 &&
    squash($el.text()) === squash($el.children("strong").text())
  );
};

/**
 * A list block, split at its h3s: the list before the first h3, then one group per h3
 * (the 2026-11 layout groups some standards' laws and organisations by the standard they
 * came from).
 */
function listGroups($: CheerioAPI, nodes: Element[]) {
  const groups: { heading?: string; items: Element[]; others: Element[] }[] = [
    { items: [], others: [] },
  ];
  for (const n of nodes) {
    if (n.tagName === "h3") groups.push({ heading: squash($(n).text()), items: [], others: [] });
    else if (n.tagName === "ul")
      groups[groups.length - 1].items.push(...$(n).children("li").toArray());
    else if (n.tagName !== "hr") groups[groups.length - 1].others.push(n);
  }
  return groups;
}

function writeStandard(path: string) {
  const $ = load(path);
  const l = localeOf(path);
  const slug = stripLocale(path).split("/")[2];
  const $root = contentRoot($);
  const name = squash($root.children("h1").first().text());
  const blocks: { heading?: string; nodes: Element[] }[] = [{ nodes: [] }];
  $root.children().each((_, el) => {
    if (el.tagName === "h1") return;
    if (el.tagName === "h2") blocks.push({ heading: squash($(el).text()), nodes: [] });
    else if (!$(el).is(".related-items, .page-provenance, .page-provenance__rule"))
      blocks[blocks.length - 1].nodes.push(el);
  });
  const [intro, ...rest] = blocks;
  // Two layouts. Until 2026-11: a bold summary line, a body, then h2 sections for the
  // requirements (a list), laws and organisations. Since: a plain summary paragraph, then a
  // bold "What this means in practice:" label and the requirements as paragraphs, then h2
  // sections for the laws and organisations.
  const label = intro.nodes.findIndex((n, i) => i > 0 && allBold($, n));
  const newLayout = !allBold($, intro.nodes[0]) && label > 0 && $(intro.nodes[0]).is("p");
  const summary =
    allBold($, intro.nodes[0]) || newLayout ? squash($(intro.nodes[0]).text()) : undefined;
  if (!summary) report.push(`- ${path}: no summary line`);
  const bodyNodes = intro.nodes.slice(summary ? 1 : 0, newLayout ? label : undefined);
  const body = md(bodyNodes.map((n) => $.html(n)).join("\n"));
  const data: Json = {
    locale: l,
    translationOf: l === "en" ? undefined : docId(slug, "en"),
    provenance: provenanceOf($, path),
    slug,
    order: 0,
    name,
    summary,
    body,
    related: relatedOf($),
  };
  if (newLayout) {
    data.requirementsHeading = squash($(intro.nodes[label]).text()).replace(/:$/, "");
    data.requirements = intro.nodes
      .slice(label + 1)
      .filter((n) => n.tagName !== "hr")
      .map((n) => md($(n).html() ?? ""));
  }
  const instrumentOf = (li: Element) => {
    const $li = $(li);
    const [issuer, ...titleParts] = squash($li.text()).split(" | ");
    const titleText = titleParts.join(" | ");
    const $a = $li.find("a").first();
    const linked = $a.length ? squash($a.text()) : titleText;
    const note =
      squash(titleText.slice(titleText.indexOf(linked) + linked.length)).replace(
        /^\((.*)\)$/,
        "$1",
      ) || undefined;
    const iid = slugify(`${issuer} ${linked}`).slice(0, 120);
    if (!instruments.has(iid))
      instruments.set(iid, {
        issuer: squash(issuer),
        title: linked,
        url: $a.attr("href"),
        note,
      });
    return iid;
  };
  const organisationOf = (li: Element) => {
    const $li = $(li);
    const text = squash($li.text());
    const bar = text.lastIndexOf(" | ");
    const descriptor = bar > 0 ? text.slice(bar + 3) : undefined;
    const $a = $li.find("a").first();
    const orgName =
      $a.length && text.startsWith(squash($a.text()))
        ? squash($a.text())
        : squash(bar > 0 ? text.slice(0, bar) : text);
    const oid = addOrg(orgName, $a.attr("href"), descriptor);
    const labelText = bar > 0 ? text.slice(0, bar) : text;
    const labelHtml =
      ($li.html() ?? "").split(" | ").slice(0, -1).join(" | ") || ($li.html() ?? "");
    return {
      organization: oid,
      label: squash(labelText) === orgName ? undefined : md(labelHtml),
      descriptor: descriptor && descriptor !== orgs.get(oid)!.descriptor ? descriptor : undefined,
    };
  };
  const kinds = newLayout
    ? ["instruments", "organisations"]
    : ["requirements", "instruments", "organisations"];
  for (const b of rest) {
    const h = b.heading!;
    const $ul = $(b.nodes.find((n) => n.tagName === "ul"));
    const others = b.nodes.filter((n) => n.tagName !== "ul");
    const items = $ul.children("li").toArray();
    const kind = kinds[rest.indexOf(b)];
    if (kind === "requirements") {
      data.requirementsHeading = h;
      data.requirementsIntro = md(others.map((n) => $.html(n)).join("\n"));
      data.requirements = items.map((li) => md($(li).html() ?? ""));
    } else if (kind === "instruments") {
      data.instrumentsHeading = h.replace(/--$/, "");
      if (h.endsWith("--")) fixes.push(`- ${path}: heading "${h}" had a stray "--"; dropped`);
      const [first, ...groups] = listGroups($, b.nodes);
      data.instruments = first.items.map(instrumentOf);
      data.instrumentGroups = groups.map((g) => ({
        heading: g.heading,
        instruments: g.items.map(instrumentOf),
      }));
    } else if (kind === "organisations") {
      data.organisationsHeading = h.replace(/\*+$/, "");
      if (/\*+$/.test(h)) fixes.push(`- ${path}: heading "${h}" had stray asterisks; dropped`);
      const [first, ...groups] = listGroups($, b.nodes);
      data.organisations = first.items.map(organisationOf);
      data.organisationGroups = groups.map((g) => ({
        heading: g.heading,
        organisations: g.items.map(organisationOf),
      }));
    } else {
      report.push(`- ${path}: unexpected section "${h}" kept in body`);
      data.body = `${data.body}\n\n## ${h}\n\n${md(b.nodes.map((n) => $.html(n)).join("\n"))}`;
    }
  }
  // Order from the standards page; failing that, from the subnav.
  const subnav = $(".subnav-panel__list a")
    .toArray()
    .map((a) => stripLocale($(a).attr("href")!).split("/")[2]);
  if (l === "en" && standardOrder.length === 0) standardOrder.push(...subnav);
  data.order = Math.max(0, standardOrder.indexOf(slug));
  put("Standard", docId(slug, l), data);
}

// ── News ──────────────────────────────────────────────────────────────────────────

const newsListing = new Map<string, { date?: string; summary?: string; category?: string }>();
function readNewsListing(path: string) {
  const $ = load(path);
  $(".news-grid article").each((_, a) => {
    const $a = $(a);
    const href = $a.find("h2 a").attr("href")!;
    newsListing.set(href.replace(/\/?$/, "/"), {
      date: $a.find("time").attr("datetime"),
      summary: squash($a.find("[class$='__excerpt']").text()),
      category: slugify($a.find("[class$='__type']").text()),
    });
  });
}

// es has one post under its own slug; it translates the marketplace piece.
const newsTranslations: Record<string, string> = {
  "El-Mercado-No-Es-La-Plaza-Del-Puebla": "the-marketplace-is-not-the-town-square",
};

function writeNews(path: string) {
  const $ = load(path);
  const l = localeOf(path);
  const slug = stripLocale(path).split("/")[2];
  const enSlug = newsTranslations[slug] ?? slug;
  const $root = contentRoot($);
  const listing = newsListing.get(path) ?? {};
  const tagLinks = $(".news-tags a")
    .toArray()
    .map((a) => stripLocale($(a).attr("href")!).replace(/\/$/, ""));
  const category = (tagLinks.find((h) => /^\/news\/(news|voices)$/.test(h))?.split("/")[2] ??
    listing.category) as string;
  const $author = $root.find(".author-block");
  const authorName = squash($author.find(".author-block__name").text());
  const $photo = $author.find("img");
  const $hero = $("main img.hero, main .hero img").first();
  const $body = $root.clone();
  $body
    .find(
      ".news-tags, h1, .author-block, .standfirst, .boilerplate, .related-items, .page-provenance, .page-provenance__rule",
    )
    .remove();
  const person = authorName ? personByName(authorName) : undefined;
  const authorBio = squash($author.find(".author-block__bio").text());
  put("NewsItem", docId(enSlug, l), {
    locale: l,
    translationOf: l === "en" ? undefined : docId(enSlug, "en"),
    provenance: provenanceOf($, path),
    slug,
    category,
    tags: tagLinks
      .filter((h) => !/^\/news(\/(news|voices))?$/.test(h))
      .map((h) => h.split("/").pop()!),
    date: listing.date,
    title: squash($root.find("h1").first().text()),
    summary: listing.summary,
    standfirst: squash($root.find(".standfirst").text()),
    author: authorName
      ? {
          person,
          name: person ? undefined : authorName,
          bio: authorBio,
          photo: assetRef($photo.attr("src"), $photo.attr("alt"), l),
        }
      : undefined,
    hero: assetRef($hero.attr("src"), $hero.attr("alt"), l),
    body: md($body.html() ?? ""),
    boilerplate: md($root.find(".boilerplate").clone().find("hr").remove().end().html() ?? ""),
  });
  if (!listing.date) report.push(`- ${path}: not in its locale's news listing, so no date`);
  const m = slug.match(/^(\d{4}-\d{2}-\d{2})-/);
  if (m && listing.date && m[1] !== listing.date)
    report.push(
      `- ${path}: slug says ${m[1]} but the listing dates it ${listing.date}; kept the listing's date`,
    );
}

// ── Site settings ─────────────────────────────────────────────────────────────────

// What each language calls itself, from the switchers on the other locales' pages.
const endonyms = new Map<string, string>();
for (const l of LOCALES) {
  const $ = load(withLocale(l, "/"));
  $(".lang-switch").each((_, a) => {
    const lang = $(a).attr("lang");
    if (lang && !endonyms.has(lang)) endonyms.set(lang, squash($(a).text()));
  });
}
for (const l of LOCALES)
  if (!endonyms.has(l)) throw new Error(`no name for ${l} in any language switcher`);

function writeSite(l: Locale) {
  const path = withLocale(l, "/");
  const $ = load(path);
  const links = (sel: string) =>
    $(sel)
      .toArray()
      .map((a) => ({ label: squash($(a).text()), href: $(a).attr("href")! }));
  const partners = $(".footer-right a")
    .toArray()
    .map((a) => {
      const $a = $(a);
      const $img = $a.find("img");
      const src = $img.attr("src");
      const name =
        {
          "/img/logo-trinity-dublin-blue.png": "Trinity College Dublin",
          "/img/logo-adapt.png": "ADAPT Centre",
          "/img/logo-sense-about-science.png": "Sense about Science",
        }[src ?? ""] ??
        $img.attr("alt") ??
        "";
      let label = $a.attr("aria-label") || $img.attr("alt") || "";
      if (!label) {
        label = name;
        fixes.push(
          `- ${path}: footer logo ${src} had empty alt text and aria-label; uses "${name}"`,
        );
      }
      const oid = addOrg(name, $a.attr("href"));
      orgs.get(oid)!.logo = assetRef(src, label, l);
      return { organization: oid, label: label === name ? undefined : label };
    });
  const $about = $("aside .info-box").first();
  const $news = load(withLocale(l, "/news/"));
  const $standard = load(withLocale(l, "/standards/provenance/"));
  const strings: Record<string, string> = {
    latestUpdates: squash($("aside .sidebar-news > h2").text()),
    seeAllUpdates: squash($("aside .sidebar__see-all").first().text()).replace(/\s*>$/, ""),
    editedBy: "Edited by",
    lastUpdated: "Last updated",
    rssFeed: squash($news(".rss-link").text()),
    rssFeedLabel: $news(".rss-link").attr("aria-label") ?? "",
    newsFilterLabel: $news(".news-pill-filter").attr("aria-label") ?? "",
    newsAll: squash($news(".news-pill").first().text()),
    viewToggleLabel: $news(".view-toggle").attr("aria-label") ?? "",
    gridView: $news("#btn-grid").attr("aria-label") ?? "",
    listView: $news("#btn-list").attr("aria-label") ?? "",
    mainNavLabel: $("nav.nav-desktop").attr("aria-label") ?? "",
    relatedContentLabel: $standard("aside.sidebar").attr("aria-label") ?? "",
    breadcrumbLabel: $standard("nav.breadcrumb").attr("aria-label") ?? "",
    standardsHeading: squash($standard(".subnav-panel__heading").text()),
  };
  const relatedLabel = pagePaths
    .filter((p) => localeOf(p) === l)
    .map((p) => squash(load(p)(".related-items__label").text()))
    .find(Boolean);
  if (relatedLabel) strings.relatedStandards = relatedLabel.replace(/:$/, "");
  // Article-level strings come from a news post in this locale.
  const post = pagePaths.find(
    (p) =>
      localeOf(p) === l &&
      /^\/(ga\/|es\/)?news\/[^/]+\/$/.test(p) &&
      !/\/news\/(news|voices)\/$/.test(p),
  );
  if (post) {
    const $p = load(post);
    strings.allStories = squash($p(".news-tags a").first().text());
    strings.articleTagsLabel = $p(".news-tags").attr("aria-label") ?? "";
  }
  const categories = $news(".news-pill")
    .toArray()
    .slice(1)
    .map((a) => ({
      slug: stripLocale($news(a).attr("href")!).split("/")[2] as "news" | "voices",
      label: squash($news(a).text()),
    }));
  put("SiteSettings", docId("site", l), {
    locale: l,
    translationOf: l === "en" ? undefined : docId("site", "en"),
    provenance: provenanceOf($, path),
    siteName: $("header .logo img").attr("alt") ?? "dotPublic",
    nav: links("nav.nav-desktop > ul a"),
    // Every language, the current one included, each named in its own language: the
    // switcher is a menu that grows as languages are added, not a pair of links.
    languages: LOCALES.map((locale) => ({ locale, label: endonyms.get(locale)! })),
    footerLinks: links(".footer-links-main a"),
    partners,
    legal: md($(".legals").html() ?? ""),
    about: $about.length
      ? {
          heading: squash($about.find("h2").text()),
          body: md($about.find("p").html() ?? ""),
          linkLabel: squash($about.find("a").text()),
          href: $about.find("a").attr("href"),
        }
      : undefined,
    donate: {
      href: $(".donate-button a").attr("href")!,
      label: $(".donate-button img").attr("alt")!,
    },
    newsCategories: categories,
    strings: Object.fromEntries(Object.entries(strings).filter(([, v]) => v)),
  });
}

// ── Run ───────────────────────────────────────────────────────────────────────────

readPeoplePage();
readStandardOrder();
for (const l of LOCALES) readNewsListing(withLocale(l, "/news/"));

const skipped: string[] = [];
const byLocale = [...pagePaths].sort(
  (a, b) => LOCALES.indexOf(localeOf(a)) - LOCALES.indexOf(localeOf(b)) || a.localeCompare(b),
);
for (const path of byLocale) {
  const route = stripLocale(path);
  if (/^\/news\/(news|voices)\/$/.test(route)) {
    skipped.push(`${path} (generated: a category listing)`);
    continue;
  }
  if (/^\/standards\/[^/]+\/$/.test(route)) writeStandard(path);
  else if (/^\/news\/[^/]+\/$/.test(route)) writeNews(path);
  else {
    const $ = load(path);
    let $root = contentRoot($);
    if (route === "/news/") $root = $root.find(".news-grid-header").first(); // the list itself is generated
    writePage(path, $, $root);
  }
}
for (const l of LOCALES) writeSite(l);

for (const [id, p] of people) {
  put("Person", id, { name: p.name, role: p.role, bio: p.bio, photo: p.photo, groups: p.groups });
}
for (const [id, o] of orgs) put("Organization", id, { ...o });
for (const [id, i] of instruments) put("Instrument", id, { ...i });

for (const path of usedAssets) {
  const a = manifest.assets[path];
  const file = join(snapshotDir, "assets", path.replace(/^\//, ""));
  const buf = readFileSync(file);
  const hash = createHash("sha256").update(buf).digest("hex");
  if (hash !== a.sha256) throw new Error(`${path}: snapshot file doesn't match the manifest`);
  files[hash] = relative(outDir, file);
  const id = assetIdOf(path);
  const alt = altByAsset.get(id) ?? {};
  if (!alt.en) {
    alt.en = Object.values(alt)[0] ?? "";
    if (!alt.en) throw new Error(`${path}: no alt text in any locale`);
  }
  put("Asset", id, {
    file: fileRef(hash, a.type.split(";")[0], fileNameOf(path)),
    path,
    mediaType: a.type.split(";")[0],
    bytes: a.bytes,
    ...dimensions(buf, a.type),
    alt,
  });
}
const logo = "/img/logo.svg";
if (!usedAssets.has(logo) && manifest.assets[logo]) {
  const buf = readFileSync(join(snapshotDir, "assets", "img/logo.svg"));
  const hash = createHash("sha256").update(buf).digest("hex");
  files[hash] = relative(outDir, join(snapshotDir, "assets", "img/logo.svg"));
  put("Asset", "logo.svg", {
    file: fileRef(hash, "image/svg+xml", "logo.svg"),
    path: logo,
    mediaType: "image/svg+xml",
    bytes: buf.length,
    ...dimensions(buf, "svg"),
    alt: { en: "dotPublic" },
  });
}

// ── Write ─────────────────────────────────────────────────────────────────────────

mkdirSync(outDir, { recursive: true });
const sorted = [...records.values()].sort(
  (a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id),
);
writeFileSync(join(outDir, "schemas.json"), JSON.stringify(schemas, null, 2) + "\n");
writeFileSync(
  join(outDir, "records.ndjson"),
  sorted.map((r) => JSON.stringify({ id: r.id, type: r.type, data: r.data })).join("\n") + "\n",
);
writeFileSync(join(outDir, "files.json"), JSON.stringify(files, null, 2) + "\n");

const counts = Object.entries(Object.groupBy(sorted, (r) => r.type)).map(
  ([t, rs]) => `${t} ${rs!.length}`,
);
const out = [
  "# Import report",
  "",
  `From the dotpublic.org snapshot retrieved ${manifest.fetched}, by \`tools/extract.ts\`.`,
  "",
  `Records: ${sorted.length} (${counts.join(", ")}). Files: ${Object.keys(files).length}.`,
  "",
  "## Notes",
  "",
  ...report,
  "",
  "## Fixes made on import",
  "",
  ...(fixes.length ? [...new Set(fixes)] : ["None."]),
  "",
  "## Not imported as records",
  "",
  ...skipped.map((s) => `- ${s}`),
  "- The news listings' cards (generated from NewsItem records)",
  "- Fonts, CSS and scripts (the site's code, not its content)",
  "- The Open Collective donate image (a third-party request; the rebuild draws its own button)",
  "",
];
writeFileSync(join(outDir, "report.md"), out.join("\n"));
console.log(`${sorted.length} records (${counts.join(", ")}), ${Object.keys(files).length} files`);
