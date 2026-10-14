// Run after `pnpm data` (or `pnpm data:local`): these read the loaded collection.
import { describe, expect, it } from "vitest";
import { alternates, formatDate, markdown, resolveHref, routes, t } from "./site.ts";
import { readableText } from "./history.ts";

describe("resolveHref", () => {
  it("adds the trailing slash the built site serves", () => {
    expect(resolveHref("/funding", "/")).toBe("/funding/");
    expect(resolveHref("/people/#tony-ageh", "/")).toBe("/people/#tony-ageh");
  });
  it("sends a language's link to a page it lacks to the English page", () => {
    expect(resolveHref("/ga/policies/", "/ga/terms-of-use/")).toBe("/policies/");
  });
  it("follows the old misspelled slug", () => {
    expect(resolveHref("/standards/responsbility-to-the-future", "/")).toBe(
      "/standards/responsibility-to-the-future/",
    );
  });
  it("leaves external links and files alone", () => {
    expect(resolveHref("https://www.tcd.ie", "/")).toBe("https://www.tcd.ie");
    expect(resolveHref("/img/logo.svg", "/")).toBe("/img/logo.svg");
  });
});

describe("markdown", () => {
  it("never loads an image from another site", () => {
    const html = markdown(
      "[![Donate on Open Collective](https://opencollective.com/x.png)](https://opencollective.com/dotpublic)",
      "/",
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("Donate on Open Collective");
    expect(html).toContain('href="https://opencollective.com/dotpublic"');
  });
  it("shows raw HTML in content as text", () => {
    expect(markdown("<script>alert(1)</script>", "/")).not.toContain("<script>");
  });
});

describe("languages", () => {
  it("finds a standard's translations", () => {
    const provenance = routes().find(
      (r) => r.kind === "standard" && r.path === "/standards/provenance/",
    )!;
    const alts = alternates(provenance);
    expect(alts.map((a) => a.locale)).toEqual(["en", "ga", "es"]);
    expect(alts.find((a) => a.locale === "ga")).toMatchObject({
      path: "/ga/standards/provenance/",
      exists: true,
    });
  });
  it("sends a language without the page to its home page", () => {
    const people = routes().find((r) => r.kind === "page" && r.path === "/people/")!;
    expect(alternates(people).find((a) => a.locale === "es")).toMatchObject({
      path: "/es/",
      exists: false,
    });
  });
  it("falls back to English for a string a language doesn't have", () => {
    expect(t("ga", "history")).toBe("History");
    expect(t("ga", "latestUpdates")).toBe("Nuashonruithe le déanaí");
  });
  it("writes English dates the British way", () => {
    expect(formatDate("2026-09-30", "en")).toBe("30 September 2026");
  });
});

describe("history", () => {
  it("diffs what readers see, not the provenance", () => {
    expect(
      readableText({
        heading: "Funding",
        body: "Text",
        provenance: { editedByName: "X" },
        locale: "en",
      }),
    ).toBe("Funding\n\nText");
  });
});
