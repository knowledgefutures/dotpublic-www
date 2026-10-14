// Bring the mirror up to the Underlay head: on first boot, nightly, and from "Sync now".
// Publishing from this Worker keeps the mirror current by itself; sync is for versions
// pushed from anywhere else, and for the files R2 doesn't have yet.

import {
  getHead,
  recordVersion,
  replaceRecords,
  replaceSchemas,
  setState,
  type Db,
} from "./mirror.ts";
import type { Env } from "./env.ts";
import { underlay } from "./underlay.ts";

export type SyncResult = { from: string | null; to: string; versions: number; files: number };

export async function sync(env: Env, d: Db): Promise<SyncResult> {
  const ul = underlay(env);
  const info = await ul.info();
  if (!info.head) throw new Error(`${env.UNDERLAY_COLLECTION} has no versions`);
  const local = await getHead(d);
  await setState(d, "collection", { visibility: info.visibility, ark: info.ark });

  let added = 0;
  if (local?.hash !== info.head.hash) {
    const versions = await ul.versions();
    const known = local ? versions.findIndex((v) => v.semver === local.semver) : -1;
    for (const v of versions.slice(known + 1)) {
      const diff = await ul.diff(v.semver);
      await recordVersion(
        d,
        { semver: v.semver, hash: v.hash, createdAt: v.createdAt, message: v.message ?? null },
        [
          ...diff.added.map((r) => ({
            type: r.type,
            id: r.id,
            change: "added" as const,
            data: r.data,
          })),
          ...diff.updated.map((r) => ({
            type: r.type,
            id: r.id,
            change: "updated" as const,
            data: r.data,
          })),
          ...diff.removed.map((r) => ({
            type: r.type,
            id: r.id,
            change: "removed" as const,
            data: null,
          })),
        ],
      );
      added++;
    }
    await replaceRecords(d, await ul.records(info.head.semver));
    await replaceSchemas(d, await ul.schemas(info.head.semver));
    await setState(d, "head", info.head);
  }

  // Files the records reference that R2 doesn't hold yet.
  let files = 0;
  const assets = await env.DB.prepare(
    "select json_extract(data, '$.file.\"$file\"') as f from records where type = 'Asset'",
  ).all<{ f: string }>();
  for (const { f } of assets.results) {
    const hash = f?.slice(7);
    if (!hash || (await env.FILES.head(`files/${hash}`))) continue;
    await env.FILES.put(`files/${hash}`, await ul.file(hash));
    files++;
  }

  await setState(d, "lastSync", new Date().toISOString());
  return { from: local?.semver ?? null, to: info.head.semver, versions: added, files };
}
