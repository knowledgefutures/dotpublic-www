import { describe, expect, it } from "vitest";
import { publisherName } from "./publish.ts";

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
