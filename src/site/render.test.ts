// Renders every route of the site from the import's records (import/out, made by
// `pnpm import:extract`) and checks what standards.md asks of every page.

import { readFileSync } from "node:fs";
import * as cheerio from "cheerio";
import { describe, expect, it } from "vitest";
import { buildHistory } from "./history.ts";
import { Site, type Rec } from "./model.ts";
import { render } from "./render.tsx";
import type { Ctx } from "./views/types.ts";

const records: Rec[] = readFileSync("import/out/records.ndjson", "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));
const site = new Site(records);
const ctx: Ctx = {
  site,
  version: { semver: "v1.1.0", hash: "ulv2:test" },
  collection: "dotpublic/www",
  underlayWeb: "https://www.underlay.org",
  canonical: "https://dotpublic.org",
  assets: { css: "/assets/site.css", js: "/assets/site.js" },
};
const noHistory = async () => [];
const STATIC = /^\/(assets|fonts|img|files|media)\//;

describe("every page", async () => {
  const pages = await Promise.all(
    site.routes.map(async (r) => ({
      path: r.path,
      out: await render(ctx, r.path, noHistory, { indexable: true }),
    })),
  );

  it("renders, with a title and a language", () => {
    for (const { path, out } of pages) {
      expect(out.kind, path).toBe("html");
      if (out.kind !== "html") continue;
      const $ = cheerio.load(out.html);
      expect($("title").text().trim(), path).not.toBe("");
      expect($("html").attr("lang"), path).toBeTruthy();
    }
  });

  it("loads nothing from another site and has no inline script or style", () => {
    for (const { path, out } of pages) {
      if (out.kind !== "html") continue;
      const $ = cheerio.load(out.html);
      $(
        "img[src], script[src], source[srcset], link[rel=stylesheet], link[rel=preload], link[rel=icon]",
      ).each((_, el) => {
        const url = $(el).attr("src") ?? $(el).attr("srcset") ?? $(el).attr("href") ?? "";
        expect(url, `${path}: ${url}`).toMatch(/^\//);
      });
      expect($("[style]").length, `${path}: style attribute`).toBe(0);
      expect($("style").length, `${path}: <style>`).toBe(0);
      $("script:not([src])").each((_, el) =>
        expect($(el).attr("type"), `${path}: inline script`).toBe("application/ld+json"),
      );
    }
  });

  it("gives every image alt text", () => {
    for (const { path, out } of pages) {
      if (out.kind !== "html") continue;
      const $ = cheerio.load(out.html);
      $("img").each((_, el) =>
        expect($(el).attr("alt"), `${path}: ${$(el).attr("src")}`).toBeDefined(),
      );
    }
  });

  it("links only to pages that exist", () => {
    const broken: string[] = [];
    for (const { path, out } of pages) {
      if (out.kind !== "html") continue;
      const $ = cheerio.load(out.html);
      $("a[href^='/']").each((_, el) => {
        const href = $(el).attr("href")!.split("#")[0]!.split("?")[0]!;
        if (!href || STATIC.test(href) || href.endsWith(".xml")) return;
        if (!site.route(href)) broken.push(`${path} → ${href}`);
      });
    }
    // The Media page's logo download (/img/logo.png) is a static file.
    expect(broken.filter((b) => !b.endsWith("/img/logo.png"))).toEqual([]);
  });
});

describe("routes", () => {
  it("redirects the earlier site's moved and misspelled paths", async () => {
    expect(
      await render(ctx, "/standards/responsbility-to-the-future/", noHistory, { indexable: true }),
    ).toEqual({ kind: "redirect", location: "/standards/responsibility-to-the-future/" });
    expect(await render(ctx, "/funding", noHistory, { indexable: true })).toEqual({
      kind: "redirect",
      location: "/funding/",
    });
    expect(await render(ctx, "/ga/policies/", noHistory, { indexable: true })).toEqual({
      kind: "redirect",
      location: "/policies/",
    });
    expect(await render(ctx, "/about-this-site/", noHistory, { indexable: true })).toEqual({
      kind: "redirect",
      location: "/terms-of-use/#15-about-this-website-platform",
    });
  });
  it("doesn't take a short path for a language", async () => {
    for (const path of ["/faq/", "/foo/", "/abc-def/"]) {
      const out = await render(ctx, path, noHistory, { indexable: true });
      expect(out.kind === "html" && out.status, path).toBe(404);
    }
  });
  it("links only to web pages, email, and the site", () => {
    expect(ctx.site.href("javascript:alert(1)")).toBe("#");
    expect(ctx.site.href(" data:text/html,x")).toBe("#");
    expect(ctx.site.href("https://example.org/")).toBe("https://example.org/");
    expect(ctx.site.href("mailto:info@dotpublic.org")).toBe("mailto:info@dotpublic.org");
  });
  it("answers 404 in the path's language", async () => {
    const out = await render(ctx, "/ga/nothing-here/", noHistory, { indexable: true });
    expect(out.kind === "html" && out.status).toBe(404);
    expect(out.kind === "html" && cheerio.load(out.html)("html").attr("lang")).toBe("ga");
  });
  it("asks not to be indexed when it isn't the canonical host", async () => {
    expect(await render(ctx, "/robots.txt", noHistory, { indexable: false })).toMatchObject({
      body: "User-agent: *\nDisallow: /\n",
    });
  });
});

describe("site", () => {
  it("links a language's missing page to the English one", () => {
    expect(site.href("/ga/policies/")).toBe("/policies/");
    expect(site.href("/funding")).toBe("/funding/");
  });
  it("lists every language for the menu, with translations where they exist", () => {
    const provenance = site.route("/standards/provenance/")!;
    expect(site.alternates(provenance).map((a) => [a.locale, a.exists])).toEqual([
      ["en", true],
      ["ga", true],
      ["es", true],
    ]);
    expect(site.alternates(site.route("/people/")!).find((a) => a.locale === "es")).toMatchObject({
      path: "/es/",
      exists: false,
    });
  });
  it("shows Open Collective's button from a copy here, never from their site", () => {
    const html = site.markdown(
      "[![Donate](https://opencollective.com/dotpublic/donate/button@2x.png?color=blue)](https://opencollective.com/dotpublic/donate)",
    );
    expect(html).toContain('src="/img/opencollective-donate.png"');
    expect(site.markdown("![x](https://example.com/x.png)")).not.toContain("<img");
  });
  it("shows only images from this site", () => {
    for (const src of ["HTTPS://example.com/x.png", "/\\example.com/x.png", "data:image/png,x"])
      expect(site.markdown(`![x](${src})`), src).not.toContain("<img");
    expect(site.markdown("![x](/img/logo.png)")).toContain('<img src="/img/logo.png"');
  });
  it("never redirects to another site", async () => {
    const page = records.find((r) => r.type === "Page")!;
    const evil = new Site([
      ...records,
      { ...page, id: "evil@en", data: { ...page.data, route: "//example.com/" } },
    ]);
    const out = await render({ ...ctx, site: evil }, "//example.com", noHistory, {
      indexable: true,
    });
    expect(out.kind).not.toBe("redirect");
  });
  it("writes English dates the British way", () => {
    expect(site.formatDate("2026-09-30", "en")).toBe("30 September 2026");
  });
});

describe("history", () => {
  const S = [{ type: "Section", id: "s@en", label: "S" }];
  const ch = (
    release: number,
    semver: string | null,
    change: "added" | "updated" | "removed",
    hash: string | null,
    body: string | null,
    note = `n${release}`,
    by: string | null = "B",
    changeNote?: string,
  ) => ({
    release,
    semver,
    createdAt: `2026-10-${10 + release}T00:00:00Z`,
    note,
    by,
    change,
    hash,
    data: body === null ? null : { body, provenance: { editedByName: by, changeNote } },
  });
  const words = (diff: { added?: boolean; removed?: boolean; value: string }[]) =>
    diff.map((d) => (d.added ? `+${d.value}` : d.removed ? `-${d.value}` : d.value)).join("");

  it("diffs what readers see, not Markdown or provenance", () => {
    const v = buildHistory(site, S, () => [
      ch(1, "v1.0.0", "added", "h1", "Old **text**", "a", null),
      ch(2, "v1.1.0", "updated", "h2", "New **text**", "b", "B", "why"),
    ]);
    expect(v.map((x) => x.semver)).toEqual(["v1.1.0", "v1.0.0"]);
    expect(v[0]!.parts[0]!.changeNote).toBe("why");
    expect(words(v[0]!.parts[0]!.diff!)).toBe("-Old+New text");
  });

  it("lists only what's in Underlay", () => {
    const v = buildHistory(site, S, () => [
      ch(1, "v1.0.0", "added", "h1", "One"),
      ch(2, null, "updated", "h2", "Two"),
    ]);
    expect(v.map((x) => x.semver)).toEqual(["v1.0.0"]);
  });

  it("makes one entry of the publishes in a version, diffed version to version", () => {
    const v = buildHistory(site, S, () => [
      ch(1, "v1.0.0", "added", "h1", "One"),
      ch(2, "v1.1.0", "updated", "h2", "Two", "first", "A"),
      ch(3, "v1.1.0", "updated", "h3", "Three", "second", "B"),
    ]);
    expect(v).toHaveLength(2);
    expect(v[0]!.notes).toEqual([
      { note: "first", by: "A" },
      { note: "second", by: "B" },
    ]);
    expect(words(v[0]!.parts[0]!.diff!)).toBe("-One+Three");
  });

  it("leaves out a publish undone before the push", () => {
    // Added, then unpublished, both before v1.1.0 went out: Underlay never had it.
    const added = buildHistory(site, S, () => [
      ch(1, "v1.1.0", "added", "h1", "Draft"),
      ch(2, "v1.1.0", "removed", null, null),
    ]);
    expect(added).toEqual([]);
    // Changed, then put back.
    const changed = buildHistory(site, S, () => [
      ch(1, "v1.0.0", "added", "h1", "One"),
      ch(2, "v1.1.0", "updated", "h2", "Oops"),
      ch(3, "v1.1.0", "updated", "h1", "One"),
    ]);
    expect(changed.map((x) => x.semver)).toEqual(["v1.0.0"]);
  });

  it("shows a removal once it's in Underlay, and a later return as added", () => {
    const v = buildHistory(site, S, () => [
      ch(1, "v1.0.0", "added", "h1", "One"),
      ch(2, "v1.1.0", "removed", null, null),
      ch(3, "v1.2.0", "added", "h1", "One"),
    ]);
    expect(v.map((x) => [x.semver, x.parts[0]!.change])).toEqual([
      ["v1.2.0", "added"],
      ["v1.1.0", "removed"],
      ["v1.0.0", "added"],
    ]);
  });
});
