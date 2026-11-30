// Pull from Underlay: versions pushed from anywhere but this site (and everything, on first
// boot). Nightly, from "Check Underlay now", and before every push. Records with changes
// here that haven't been pushed are left alone and reported as conflicts; the next push
// sends the site's version.

import { Validator } from "@cfworker/json-schema";
import { and, eq } from "drizzle-orm";
import { recordHash, sha256Hex } from "../shared/canonical.ts";
import { schemas as siteSchemas } from "../shared/schema.ts";
import * as t from "./db/schema.ts";
import type { Env } from "./env.ts";
import {
  ASSET_HASH_SQL,
  getHead,
  getState,
  inserts,
  nextId,
  pending,
  setState,
  transaction,
  type Db,
} from "./mirror.ts";
import { underlay } from "./underlay.ts";

export type SyncResult = {
  from: string | null;
  to: string;
  versions: number;
  files: number;
  conflicts: string[];
};

const validators = new Map<string, Validator>();
/** Whether a record pulled from Underlay is one the site can show: its type, and valid. */
function fitsSite(type: string, data: unknown) {
  const schema = (siteSchemas as Record<string, object>)[type];
  if (!schema) return false;
  let v = validators.get(type);
  if (!v) validators.set(type, (v = new Validator(schema as never, "7", false)));
  return v.validate(data).valid;
}

export async function sync(env: Env, d: Db): Promise<SyncResult> {
  const ul = underlay(env);
  const info = await ul.info();
  if (!info.head) throw new Error(`${env.UNDERLAY_COLLECTION} has no versions`);
  const local = await getHead(d);
  await setState(d, "collection", { visibility: info.visibility, ark: info.ark });

  let pulled = 0;
  let conflicts: string[] = [];
  if (local?.hash !== info.head.hash) {
    const mine = new Set((await pending(env)).map((p) => `${p.type}/${p.id}`));
    const versions = await ul.versions();
    const known = local ? versions.findIndex((v) => v.semver === local.semver) : -1;
    let release = await nextId(env, "releases", "id");
    let seq = await nextId(env, "versions", "seq");
    for (const v of versions.slice(known + 1)) {
      const diff = await ul.diff(v.semver);
      const rows = await Promise.all([
        ...diff.added.map(async (r) => ({
          release,
          type: r.type,
          id: r.id,
          change: "added" as const,
          data: r.data,
          hash: await recordHash(r.type, r.id, r.data),
        })),
        ...diff.updated.map(async (r) => ({
          release,
          type: r.type,
          id: r.id,
          change: "updated" as const,
          data: r.data,
          hash: await recordHash(r.type, r.id, r.data),
        })),
        ...diff.removed.map(async (r) => ({
          release,
          type: r.type,
          id: r.id,
          change: "removed" as const,
          data: null,
          hash: null,
        })),
      ]);
      await transaction(d, [
        d
          .insert(t.versions)
          .values({
            semver: v.semver,
            seq: seq++,
            hash: v.hash,
            createdAt: v.createdAt,
            message: v.message ?? null,
          })
          .onConflictDoNothing(),
        d.insert(t.releases).values({
          id: release,
          createdAt: v.createdAt,
          note: v.message ?? null,
          semver: v.semver,
        }),
        ...inserts(d, t.changes, rows, 6),
      ]);
      release++;
      pulled++;
    }

    // The head's records: the Underlay hashes for all, the data for those not changed here.
    const head = await Promise.all(
      (await ul.records(info.head.semver)).map(async (r) => ({
        ...r,
        hash: await recordHash(r.type, r.id, r.data),
      })),
    );
    const headKeys = new Set(head.map((r) => `${r.type}/${r.id}`));
    const current = await env.DB.prepare("select type, id, hash from records").all<{
      type: string;
      id: string;
      hash: string;
    }>();
    const localHash = new Map(current.results.map((r) => [`${r.type}/${r.id}`, r.hash]));
    const statements: any[] = [
      d.delete(t.underlay),
      ...inserts(
        d,
        t.underlay,
        head.map((r) => ({ type: r.type, id: r.id, hash: r.hash })),
        3,
      ),
    ];
    for (const r of head) {
      const key = `${r.type}/${r.id}`;
      if (localHash.get(key) === r.hash) continue;
      if (mine.has(key)) conflicts.push(key);
      else if (!fitsSite(r.type, r.data)) {
        // Whoever pushes can loosen the collection's schemas, so the site checks against its
        // own. A record it can't show stays as it was here, reported as a conflict.
        console.error("record from Underlay doesn't fit the site's schema", key);
        conflicts.push(key);
      } else
        statements.push(
          d
            .insert(t.records)
            .values(r)
            .onConflictDoUpdate({
              target: [t.records.type, t.records.id],
              set: { data: r.data, hash: r.hash },
            }),
        );
    }
    for (const r of current.results) {
      const key = `${r.type}/${r.id}`;
      if (headKeys.has(key)) continue;
      if (mine.has(key)) continue; // added here, not pushed yet
      statements.push(
        d.delete(t.records).where(and(eq(t.records.type, r.type), eq(t.records.id, r.id))),
      );
    }
    await transaction(d, statements);

    const schemas = await ul.schemas(info.head.semver);
    await transaction(d, [
      d.delete(t.schemas),
      ...inserts(
        d,
        t.schemas,
        Object.entries(schemas).map(([type, schema]) => ({ type, schema })),
        2,
      ),
    ]);
    await setState(d, "head", info.head);
    if (pulled) await setState(d, "live", { release: release - 1 });
    await setState(d, "conflicts", conflicts);
  } else {
    conflicts = (await getState<string[]>(d, "conflicts")) ?? [];
  }

  // Files the records reference that R2 doesn't hold yet.
  let files = 0;
  const assets = await env.DB.prepare(
    // The file's hash, from `$asset` (ul:asset:<hex>) or the older `$file` (sha256:<hex>).
    `select ${ASSET_HASH_SQL} as f from records where type = 'Asset'`,
  ).all<{ f: string }>();
  for (const { f: hash } of assets.results) {
    // Only a real hash goes into a storage key or an Underlay URL.
    if (!hash || !/^[0-9a-f]{64}$/.test(hash) || (await env.FILES.head(`files/${hash}`))) continue;
    try {
      const bytes = await ul.file(hash);
      if ((await sha256Hex(bytes)) !== hash) {
        console.error("file from Underlay doesn't match its hash", hash);
        continue;
      }
      await env.FILES.put(`files/${hash}`, bytes);
      files++;
    } catch {
      // A file uploaded here and not pushed yet isn't on Underlay; it's already in R2.
    }
  }

  await setState(d, "lastSync", new Date().toISOString());
  return { from: local?.semver ?? null, to: info.head.semver, versions: pulled, files, conflicts };
}
