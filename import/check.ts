// Check the extractor's output against the schemas and the snapshot.
//
// Usage: node import/check.ts <out dir> [snapshot dir]   (pnpm import:check)
//
// 1. Every record validates against its type's schema, with Underlay's validator
//    (@cfworker/json-schema, draft-07; protocol §5.1).
// 2. Every reference names a record that exists, and every file is present.
// 3. With a snapshot: every word of each scraped page's content is somewhere in the
//    records for that page or the records they reference, so the import dropped nothing.

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Validator } from "@cfworker/json-schema";
import * as cheerio from "cheerio";

const [dir, snapshotDir] = process.argv.slice(2);
const schemas = JSON.parse(readFileSync(join(dir, "schemas.json"), "utf8")) as Record<
  string,
  object
>;
const lines = readFileSync(join(dir, "records.ndjson"), "utf8").trim().split("\n");
const files = JSON.parse(readFileSync(join(dir, "files.json"), "utf8")) as Record<string, string>;
type Rec = { id: string; type: string; data: Record<string, unknown> };
const records = lines.map((l) => JSON.parse(l) as Rec);
const byKey = new Map(records.map((r) => [`${r.type}/${r.id}`, r]));
const errors: string[] = [];

const validators = Object.fromEntries(
  Object.entries(schemas).map(([t, s]) => [t, new Validator(s as never, "7", false)]),
);
for (const r of records) {
  const v = validators[r.type];
  if (!v) {
    errors.push(`${r.type}/${r.id}: no schema`);
    continue;
  }
  const res = v.validate(r.data);
  if (!res.valid)
    errors.push(
      `${r.type}/${r.id}: ${res.errors.map((e) => `${e.instanceLocation} ${e.error}`).join("; ")}`,
    );
}

// Reference fields, by the type they point at.
const refs: [string, string, (d: any) => unknown[]][] = [
  ["Page", "Section", (d) => d.sections ?? []],
  ["Section", "Page", (d) => [d.page]],
  ["Section", "Person", (d) => d.people?.entries.map((e: any) => e.person) ?? []],
  ["Standard", "Instrument", (d) => d.instruments ?? []],
  ["Standard", "Organization", (d) => d.organisations?.map((o: any) => o.organization) ?? []],
  ["NewsItem", "Person", (d) => [d.author?.person]],
  ["NewsItem", "Asset", (d) => [d.author?.photo, d.hero]],
  ["Person", "Asset", (d) => [d.photo]],
  ["Organization", "Asset", (d) => [d.logo]],
  ["SiteSettings", "Organization", (d) => d.partners?.map((p: any) => p.organization) ?? []],
];
for (const r of records) {
  const p = r.data.provenance as { editedBy?: string } | undefined;
  if (p?.editedBy && !byKey.has(`Person/${p.editedBy}`))
    errors.push(`${r.type}/${r.id}: editedBy ${p.editedBy} not found`);
  if (r.data.translationOf && !byKey.has(`${r.type}/${r.data.translationOf}`))
    errors.push(`${r.type}/${r.id}: translationOf ${r.data.translationOf} not found`);
  for (const [from, to, get] of refs) {
    if (r.type !== from) continue;
    for (const id of get(r.data).filter(Boolean))
      if (!byKey.has(`${to}/${id}`)) errors.push(`${r.type}/${r.id}: ${to} ${id} not found`);
  }
  if (r.type === "Asset") {
    const hash = (r.data.file as { $file: string }).$file.slice(7);
    if (!files[hash] || !existsSync(join(dir, files[hash])))
      errors.push(`${r.type}/${r.id}: file ${hash} missing`);
  }
}

// Coverage.
let checked = 0;
const gaps: string[] = [];
if (snapshotDir) {
  const strings = (v: unknown, out: string[] = []): string[] => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
    else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
    return out;
  };
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .normalize("NFC")
        .replace(/[*_`#>\[\]()|\\]/g, " ")
        .split(/[^\p{L}\p{N}'’]+/u)
        .filter((w) => w.length > 2),
    );
  // A record's text, with what it references one level down.
  const textOf = (r: Rec) => {
    const parts = strings(r.data);
    for (const [from, to, get] of refs)
      if (r.type === from)
        for (const id of get(r.data).filter(Boolean))
          parts.push(...strings(byKey.get(`${to}/${id}`)?.data));
    if (r.type === "Page")
      for (const sid of (r.data.sections as string[]) ?? []) {
        const s = byKey.get(`Section/${sid}`);
        if (s)
          parts.push(
            ...strings(s.data),
            ...((s.data.people as any)?.entries ?? []).flatMap((e: any) =>
              strings(byKey.get(`Person/${e.person}`)?.data),
            ),
          );
      }
    return parts.join(" ");
  };
  for (const r of records) {
    const src = (r.data.provenance as { source?: { url: string } } | undefined)?.source?.url;
    if (!src || !["Page", "Standard", "NewsItem"].includes(r.type)) continue;
    const path = new URL(src).pathname.replace(/^\/|\/$/g, "");
    const $ = cheerio.load(readFileSync(join(snapshotDir, "pages", path, "index.html"), "utf8"));
    $(
      ".page-provenance, .page-provenance__rule, .related-items__label, aside, script, nav.breadcrumb, .news-tags, .news-grid, .news-list-view, .news-filter-row",
    ).remove();
    const main = $("main .main-column").first().length
      ? $("main .main-column").first()
      : $("main .page-content").first();
    const have = words(textOf(r));
    const missing = [...words(main.text())].filter((w) => !have.has(w));
    checked++;
    if (missing.length)
      gaps.push(
        `${r.type}/${r.id}: ${missing.length} words not in the records: ${missing.slice(0, 12).join(", ")}`,
      );
  }
}

console.log(
  `${records.length} records, ${Object.keys(files).length} files${snapshotDir ? `, ${checked} pages checked for coverage` : ""}`,
);
for (const e of errors) console.log(`error: ${e}`);
for (const g of gaps) console.log(`gap: ${g}`);
process.exit(errors.length || gaps.length ? 1 : 0);
