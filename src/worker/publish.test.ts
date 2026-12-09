import { describe, expect, it } from "vitest";
import { addressClashes, publisherName } from "./publish.ts";

describe("publisherName", () => {
  it("names the Person someone publishes as, before their account's name", () => {
    expect(publisherName("Jake B", "Jake Berger")).toBe("Jake Berger");
    expect(publisherName("Travis Rich")).toBe("Travis Rich");
  });
  it("never publishes an email address as a name", () => {
    expect(publisherName("jake@dotpublic.org")).toBeNull();
    expect(publisherName("jake@dotpublic.org", "Jake Berger")).toBe("Jake Berger");
    expect(publisherName("  ", null)).toBeNull();
  });
});

describe("addressClashes", () => {
  const page = (id: string, route: string, locale = "en") => ({
    type: "Page",
    id,
    data: { route, locale },
  });
  it("stops a page moving onto another page's address", () => {
    const live = [page("who-we-are@en", "/who-we-are/"), page("governance@en", "/governance/")];
    expect(addressClashes(live, [page("governance@en", "/who-we-are/")], [])).toEqual([
      "/who-we-are/ would belong to more than one page: Page/who-we-are@en, Page/governance@en",
    ]);
  });
  it("allows it when the other page is removed or moved in the same publish", () => {
    const live = [page("who-we-are@en", "/who-we-are/"), page("governance@en", "/governance/")];
    const moved = page("governance@en", "/who-we-are/");
    expect(addressClashes(live, [moved], [{ type: "Page", id: "who-we-are@en" }])).toEqual([]);
    expect(addressClashes(live, [moved, page("who-we-are@en", "/about/")], [])).toEqual([]);
  });
  it("keeps languages apart, and ignores clashes the publish doesn't touch", () => {
    const live = [page("a@en", "/a/"), page("a@ga", "/a/", "ga"), page("b@en", "/b/")];
    expect(addressClashes(live, [page("a@ga", "/a/", "ga")], [])).toEqual([]);
    const old = [page("x@en", "/x/"), page("y@en", "/x/")];
    expect(addressClashes(old, [page("a@en", "/a/")], [])).toEqual([]);
  });
});
