// Turn a later snapshot's extraction into drafts against what the site has published.
//
// Usage: node import/reimport.ts <new records.ndjson> <live records.ndjson> <base records.ndjson> <out dir>
//
//   new    import/extract.ts run on the later snapshot
//   live   the site's published records ({type, id, data, hash} per line; from D1 `records`)
//   base   import/extract.ts run on the first snapshot: a live record it doesn't produce was
//          made in the collection (About this site), and the re-import leaves it alone
//
// Writes <out>/drafts.json ({type, id, data | null, baseHash} per draft: null deletes) and
// <out>/report.md. The drafts go into the admin for review; publishing them is the re-import.
//
// What comes over was agreed with dotPublic (Jake Berger, 2026-11-16): the five current
// standards; every English page and news item; and in Irish and Spanish only the five
// top-level pages, as they are, so their addresses keep working while they're retranslated.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { schemas } from "../src/shared/schema.ts";

const STANDARDS = [
  "privacy",
  "universality",
  "transparency",
  "accountability",
  "responsibility-to-the-future",
];
const TRANSLATED_PAGES = ["home", "standards", "partners", "funding", "who-we-are"];
const ROOTS = new Set(["Page", "Standard", "NewsItem", "SiteSettings"]);
/** Entities kept only while something that's kept refers to them. */
const PRUNED = new Set(["Section", "Instrument", "Organization"]);

type Json = Record<string, any>;
type Rec = { type: string; id: string; data: Json; hash?: string };

const [newPath, livePath, basePath, outDir] = process.argv.slice(2);
if (!outDir) {
  console.error("usage: node import/reimport.ts <new> <live> <base> <out dir>");
  process.exit(1);
}
const read = (p: string): Map<string, Rec> =>
  new Map(
    readFileSync(p, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Rec)
      .map((r) => [`${r.type}/${r.id}`, r]),
  );
const fresh = read(newPath);
const live = read(livePath);
const base = read(basePath);

// ── What comes over ───────────────────────────────────────────────────────────────

const wanted = (r: Rec) => {
  const [name, l] = r.id.split("@");
  if (r.type === "Standard") return l === "en" && STANDARDS.includes(name);
  if (r.type === "SiteSettings") return true;
  if (l === "en") return true;
  return r.type === "Page" && TRANSLATED_PAGES.includes(name);
};

/** Every x-ref in a value, by the schema. */
function refs(schema: Json | undefined, v: unknown, out: string[]) {
  if (!schema || v == null) return;
  if (schema["x-ref"] && typeof v === "string") out.push(`${schema["x-ref"]}/${v}`);
  if (Array.isArray(v)) for (const x of v) refs(schema.items, x, out);
  else if (typeof v === "object") {
    for (const [k, x] of Object.entries(v as Json)) {
      const s =
        schema.properties?.[k] ??
        (typeof schema.additionalProperties === "object" ? schema.additionalProperties : undefined);
      refs(s, x, out);
    }
  }
}

const kept = new Map<string, Rec>();
const madeHere = [...live.values()].filter((r) => !base.has(`${r.type}/${r.id}`));
const queue: Rec[] = [
  ...madeHere,
  ...[...fresh.values()].filter((r) => (ROOTS.has(r.type) ? wanted(r) : !PRUNED.has(r.type))),
];
while (queue.length) {
  const r = queue.pop()!;
  const key = `${r.type}/${r.id}`;
  if (kept.has(key)) continue;
  kept.set(key, r);
  const found: string[] = [];
  refs((schemas as Json)[r.type], r.data, found);
  for (const k of found) {
    const target =
      fresh.get(k) ?? (madeHere.some((m) => `${m.type}/${m.id}` === k) ? live.get(k) : undefined);
    if (target && !kept.has(k) && (!ROOTS.has(target.type) || wanted(target))) queue.push(target);
  }
}

// ── Against what's published ──────────────────────────────────────────────────────

const isDocument = (type: string) => "provenance" in ((schemas as Json)[type]?.properties ?? {});
const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted((v as Json)[k])]),
        )
      : v;
const content = (r: Rec) => {
  const { provenance: _, ...rest } = r.data;
  return JSON.stringify(sorted(rest));
};

type Draft = { type: string; id: string; data: Json | null; baseHash: string | null };
const drafts: Draft[] = [];
const added: string[] = [];
const updated: string[] = [];
const removed: string[] = [];
const outdated: string[] = [];
for (const [key, fresh] of kept) {
  const was = live.get(key);
  if (madeHere.includes(was!)) continue;
  // The extractor can't tell every outdated translation (it compares section counts): one the
  // site has marked outdated stays so.
  const r =
    was?.data.translationStatus === "outdated" && fresh.data.translationStatus !== "outdated"
      ? { ...fresh, data: { ...fresh.data, translationStatus: "outdated" } }
      : fresh;
  if (!was) {
    let data = r.data;
    if (isDocument(r.type)) {
      // The publish stamps who edited it and when.
      const { editedBy: _a, editedByName: _b, updated: _c, ...provenance } = data.provenance ?? {};
      data = { ...data, provenance };
    }
    drafts.push({ type: r.type, id: r.id, data, baseHash: null });
    added.push(key);
  } else if (content(r) !== content(was)) {
    const data = isDocument(r.type)
      ? { ...r.data, provenance: { ...was.data.provenance, source: r.data.provenance?.source } }
      : r.data;
    drafts.push({ type: r.type, id: r.id, data, baseHash: was.hash ?? null });
    updated.push(key);
  }
}
// A translation whose English page changed here now translates an earlier version (the
// site's translations weren't redone with the English): the site says so on the page.
const changed = new Set([...added, ...updated]);
for (const [key, r] of kept) {
  if (r.type !== "Page" || !r.data.translationOf || r.data.translationStatus === "outdated")
    continue;
  const en = kept.get(`Page/${r.data.translationOf}`);
  if (!en) continue;
  const enChanged = [
    `Page/${en.id}`,
    ...(en.data.sections ?? []).map((s: string) => `Section/${s}`),
  ].some((k) => changed.has(k));
  if (!enChanged) continue;
  const data = {
    ...(drafts.find((d) => `${d.type}/${d.id}` === key)?.data ?? live.get(key)!.data),
    translationStatus: "outdated",
  };
  const i = drafts.findIndex((d) => `${d.type}/${d.id}` === key);
  if (i >= 0) drafts[i].data = data;
  else {
    drafts.push({ type: r.type, id: r.id, data, baseHash: live.get(key)?.hash ?? null });
    updated.push(key);
  }
  outdated.push(key);
}
for (const [key, r] of live) {
  if (kept.has(key) || madeHere.includes(r)) continue;
  drafts.push({ type: r.type, id: r.id, data: null, baseHash: r.hash ?? null });
  removed.push(key);
}

// ── Out ───────────────────────────────────────────────────────────────────────────

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "drafts.json"), JSON.stringify(drafts, null, 1) + "\n");
const count = (keys: string[]) => {
  const by = new Map<string, number>();
  for (const k of keys) by.set(k.split("/")[0], (by.get(k.split("/")[0]) ?? 0) + 1);
  return [...by].map(([t, n]) => `${t} ${n}`).join(", ") || "none";
};
const list = (keys: string[]) =>
  keys
    .sort()
    .map((k) => `- ${k}`)
    .join("\n");
writeFileSync(
  join(outDir, "report.md"),
  `# Re-import

${drafts.length} drafts against ${live.size} published records. Left alone, made in the collection: ${madeHere.length}.

Added: ${count(added)}. Updated: ${count(updated)}. Removed: ${count(removed)}.

## Added

${list(added)}

## Updated

${list(updated)}

## Removed

${list(removed)}

## Marked outdated

Their English changed and they didn't.

${list(outdated)}
`,
);
console.log(
  `${drafts.length} drafts: added ${count(added)}; updated ${count(updated)}; removed ${count(removed)}`,
);
