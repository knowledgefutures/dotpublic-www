// Load the collection the site is built from into .collection/, before `astro build`.
//
// By default it reads the published collection from Underlay:
//
//   UNDERLAY_API_URL     default https://www.underlay.org
//   UNDERLAY_API_KEY     needed while the collection is private; only sent as a header
//   COLLECTION           default dotpublic/www
//   COLLECTION_VERSION   default latest (a semver or ulv2: hash)
//
// COLLECTION_SOURCE=local reads ./collection instead (what tools/extract.ts wrote), for
// working on the site before a push. Its version is "local" and it has no history.
//
// Writes .collection/data.json (the version, its records, and each record's history up to
// it) and .collection/files/<hash> (the files records reference, checked against their hash).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CollectionData, HistoryEntry, RawRecord, VersionInfo } from "../src/lib/types.ts";

const OUT = ".collection";
const FILES = join(OUT, "files");
mkdirSync(FILES, { recursive: true });

const api = (process.env.UNDERLAY_API_URL ?? "https://www.underlay.org").replace(/\/$/, "");
const key = process.env.UNDERLAY_API_KEY;
const collection = process.env.COLLECTION ?? "dotpublic/www";
const wanted = process.env.COLLECTION_VERSION ?? "latest";
const base = `${api}/api/collections/${collection}`;
const headers: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};

async function get(path: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(base + path, { headers });
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) =>
        setTimeout(r, Number(res.headers.get("retry-after") ?? 0) * 1000 || 500 * 2 ** attempt),
      );
      continue;
    }
    if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res;
  }
}
const json = async <T>(path: string) => (await (await get(path)).json()) as T;
const enc = encodeURIComponent;

const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
const fileRefs = (records: RawRecord[]) =>
  records.flatMap((r) =>
    r.type === "Asset" ? [(r.data.file as { $file: string }).$file.slice(7)] : [],
  );

async function loadRemote(): Promise<CollectionData> {
  const info = await json<{
    head: { semver: string } | null;
    visibility: string;
    ark: string | null;
  }>("");
  if (!info.head) throw new Error(`${collection} has no versions`);
  const version = await json<VersionInfo & { metadata: Record<string, unknown> }>(
    `/versions/${enc(wanted)}`,
  );

  const records: RawRecord[] = (
    await (await get(`/versions/${enc(version.semver)}/records.ndjson`)).text()
  )
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

  // Every version up to this one, oldest first.
  const all: VersionInfo[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = await json<VersionInfo[]>(`/versions?limit=100&offset=${offset}`);
    all.push(...page);
    if (page.length < 100) break;
  }
  const versions = all.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const upTo = versions.slice(0, versions.findIndex((v) => v.semver === version.semver) + 1);

  // A record's history: the versions in which it was added, changed or removed, read from
  // each version's delta against the one before it.
  const history: Record<string, HistoryEntry[]> = {};
  const note = (k: string, e: HistoryEntry) => (history[k] ??= []).push(e);
  for (const [i, v] of upTo.entries()) {
    const entry = (change: HistoryEntry["change"], hash: string | null, previousHash?: string) => ({
      semver: v.semver,
      createdAt: v.createdAt,
      message: v.message ?? null,
      change,
      hash,
      ...(previousHash ? { previousHash } : {}),
    });
    if (i === 0) {
      for (let cursor = ""; ;) {
        const page = await json<{
          records: { id: string; type: string; hash: string }[];
          pagination: { hasMore: boolean; nextCursor: string };
        }>(
          `/versions/${enc(v.semver)}/manifest?limit=1000${cursor ? `&cursor=${enc(cursor)}` : ""}`,
        );
        for (const r of page.records) note(`${r.type}/${r.id}`, entry("added", r.hash));
        if (!page.pagination.hasMore) break;
        cursor = page.pagination.nextCursor;
      }
      continue;
    }
    const prev = upTo[i - 1]!.semver;
    for (let cursor = ""; ;) {
      type D = { id: string; type: string; hash: string; previousHash?: string };
      const page = await json<{
        delta: { added: D[]; updated: D[]; removed: D[] };
        pagination: { hasMore: boolean; nextCursor: string };
      }>(
        `/versions/${enc(v.semver)}/manifest?since=${enc(prev)}&limit=1000${cursor ? `&cursor=${enc(cursor)}` : ""}`,
      );
      for (const r of page.delta.added) note(`${r.type}/${r.id}`, entry("added", r.hash));
      for (const r of page.delta.updated)
        note(`${r.type}/${r.id}`, entry("updated", r.hash, r.previousHash));
      for (const r of page.delta.removed) note(`${r.type}/${r.id}`, entry("removed", null));
      if (!page.pagination?.hasMore) break;
      cursor = page.pagination.nextCursor;
    }
  }

  // The text before each change, for the history pages' diffs. Only document records
  // get diffs, and only their last few changes.
  const documents = new Set(["Page", "Section", "Standard", "NewsItem", "SiteSettings"]);
  for (const [k, entries] of Object.entries(history)) {
    const type = k.slice(0, k.indexOf("/"));
    const id = k.slice(k.indexOf("/") + 1);
    if (!documents.has(type)) continue;
    for (const e of entries.slice(-5)) {
      if (e.change === "added") continue;
      const before = upTo[upTo.findIndex((v) => v.semver === e.semver) - 1]!;
      const r = await json<{ data: Record<string, unknown> }>(
        `/versions/${enc(before.semver)}/records/${enc(type)}/${enc(id)}`,
      );
      e.before = r.data;
    }
  }

  for (const hash of new Set(fileRefs(records))) {
    const dest = join(FILES, hash);
    if (existsSync(dest) && sha256(readFileSync(dest)) === hash) continue;
    // /files/<hash> may redirect to the assets host; fetch drops the key on that hop.
    const buf = Buffer.from(await (await get(`/files/${hash}`)).arrayBuffer());
    if (sha256(buf) !== hash) throw new Error(`file ${hash}: bytes don't match the hash`);
    writeFileSync(dest, buf);
  }

  return {
    source: { api, collection, visibility: info.visibility, ark: info.ark, local: false },
    version: {
      semver: version.semver,
      hash: version.hash,
      createdAt: version.createdAt,
      message: version.message ?? null,
    },
    metadata: version.metadata ?? {},
    versions: upTo.map((v) => ({
      semver: v.semver,
      hash: v.hash,
      createdAt: v.createdAt,
      message: v.message ?? null,
    })),
    records,
    history,
  };
}

function loadLocal(): CollectionData {
  const dir = "collection";
  const records: RawRecord[] = readFileSync(join(dir, "records.ndjson"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const files = JSON.parse(readFileSync(join(dir, "files.json"), "utf8")) as Record<string, string>;
  for (const hash of new Set(fileRefs(records))) {
    const buf = readFileSync(join(dir, files[hash]!));
    if (sha256(buf) !== hash) throw new Error(`file ${hash}: bytes don't match the hash`);
    writeFileSync(join(FILES, hash), buf);
  }
  const now = new Date().toISOString();
  return {
    source: { api, collection, visibility: "local", ark: null, local: true },
    version: {
      semver: "local",
      hash: null,
      createdAt: now,
      message: "Local collection directory, not published",
    },
    metadata: JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8")),
    versions: [],
    records,
    history: {},
  };
}

const data = process.env.COLLECTION_SOURCE === "local" ? loadLocal() : await loadRemote();
writeFileSync(join(OUT, "data.json"), JSON.stringify(data));
console.log(
  `${data.source.collection} ${data.version.semver}: ${data.records.length} records, ${new Set(fileRefs(data.records)).size} files, ${data.versions.length} versions`,
);
