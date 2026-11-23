import { describe, expect, it } from "vitest";
import { assetHash, assetRef, fileNameOf } from "./asset-ref.ts";

const h = "ab".repeat(32);

describe("asset references", () => {
  it("writes the $asset form, with its type and name", () => {
    expect(assetRef(h, "image/png", "logo.png")).toEqual({
      $asset: `ul:asset:${h}`,
      mediaType: "image/png",
      fileName: "logo.png",
    });
    expect(assetRef(h)).toEqual({ $asset: `ul:asset:${h}` });
  });
  it("reads the hash from either form", () => {
    expect(assetHash(assetRef(h, "image/png"))).toBe(h);
    expect(assetHash({ $file: `sha256:${h}` })).toBe(h);
    expect(assetHash({ $asset: `sha256:${h}` })).toBeNull();
    expect(assetHash(undefined)).toBeNull();
  });
  it("names a file by the end of its path", () => {
    expect(fileNameOf("/img/people/jake-berger.png")).toBe("jake-berger.png");
    expect(fileNameOf(undefined)).toBeUndefined();
  });
});
