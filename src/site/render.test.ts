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
  it("writes English dates the British way", () => {
    expect(site.formatDate("2026-09-30", "en")).toBe("30 September 2026");
  });
});

describe("history", () => {
  it("diffs what readers see, not Markdown or provenance", () => {
    const v = buildHistory(site, [{ type: "Section", id: "s@en", label: "S" }], () => [
      {
        release: 1,
        semver: "v1.0.0",
        createdAt: "2026-10-14T00:00:00Z",
        note: "a",
        by: null,
        change: "added",
        hash: "h1",
        data: { body: "Old **text**", provenance: { editedByName: "A" } },
      },
      {
        release: 2,
        semver: null,
        createdAt: "2026-10-15T00:00:00Z",
        note: "b",
        by: "B",
        change: "updated",
        hash: "h2",
        data: { body: "New **text**", provenance: { editedByName: "B", changeNote: "why" } },
      },
    ]);
    // Newest first; the second is published here and not yet pushed.
    expect(v.map((x) => [x.release, x.semver])).toEqual([
      [2, null],
      [1, "v1.0.0"],
    ]);
    expect(v[0]!.parts[0]!.changeNote).toBe("why");
    expect(
      v[0]!.parts[0]!.diff!.map((d) =>
        d.added ? `+${d.value}` : d.removed ? `-${d.value}` : d.value,
      ).join(""),
    ).toBe("-Old+New text");
  });
});
