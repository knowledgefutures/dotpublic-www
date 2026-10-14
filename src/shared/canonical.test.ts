import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jcs, recordHash } from "./canonical.ts";

describe("jcs", () => {
  it("sorts keys by code unit, including integer-like keys", () => {
    expect(jcs({ b: 1, a: [true, null], "10": "x", "9": -0 })).toBe(
      '{"10":"x","9":0,"a":[true,null],"b":1}',
    );
  });
});

describe("recordHash", () => {
  it("matches the hash Underlay gave Standard/provenance@en in dotpublic/www v1.0.0", async () => {
    const line = readFileSync("import/out/records.ndjson", "utf8")
      .split("\n")
      .find((l) => l.startsWith('{"id":"provenance@en","type":"Standard"'));
    const r = JSON.parse(line!);
    expect(await recordHash(r.type, r.id, r.data)).toBe(
      "2f9d90149ff2c2443de689dfb498a2b172018621ce63ce95f911b3fff44b15d8",
    );
  });
});
