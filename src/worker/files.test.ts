import { describe, expect, it } from "vitest";
import { fileHeaders } from "./public.ts";

describe("served files", () => {
  it("shows images, audio and video inline, sandboxed", () => {
    for (const type of ["image/png", "audio/mpeg", "video/mp4"]) {
      const h = fileHeaders(type, "f", "x");
      expect(h["content-type"], type).toBe(type);
      expect(h["content-security-policy"]).toMatch(/^sandbox;/);
    }
  });
  it("downloads anything a browser could run, whatever its record claims", () => {
    for (const type of [
      "text/html",
      "text/javascript",
      "video/mp4,text/javascript",
      "audio/x, text/html",
      "video/",
    ]) {
      const h = fileHeaders(type, "f", "x");
      expect(h["content-type"], type).toBe("application/octet-stream");
      expect(h["content-disposition"], type).toMatch(/^attachment;/);
    }
  });
});
