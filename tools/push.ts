// Push a built collection directory to Underlay as a new version (protocol v2 §11.4,
// delta push).
//
// Usage: node --env-file=<env file> tools/push.ts <collection dir> <owner>/<slug> [--message "..."] [--dry-run]
//
// Reads UNDERLAY_API_URL and UNDERLAY_API_KEY from the environment. The key is only ever
// sent in the Authorization header; nothing here prints it.
//
// The push replaces the collection's contents with the directory's: it sends the full
// type set, every record, and a delete for each record the head has that the directory
// doesn't. The server only stores what changed.

import { readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const dryRun = args.includes("--dry-run") && !!args.splice(args.indexOf("--dry-run"), 1);
const message = flag("--message") ?? "Update from dotpublic-www";
const [dir, target] = args;
if (!dir || !target?.includes("/")) {
  console.error(
    'usage: node --env-file=<env> tools/push.ts <collection dir> <owner>/<slug> [--message "..."] [--dry-run]',
  );
  process.exit(1);
}

const apiUrl = process.env.UNDERLAY_API_URL?.replace(/\/$/, "");
const key = process.env.UNDERLAY_API_KEY;
if (!apiUrl || !key) {
  console.error("UNDERLAY_API_URL and UNDERLAY_API_KEY must be set");
  process.exit(1);
}
const base = `${apiUrl}/api/collections/${target}`;

const schemas = JSON.parse(readFileSync(join(dir, "schemas.json"), "utf8"));
const metadata = JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8"));
const files = JSON.parse(readFileSync(join(dir, "files.json"), "utf8")) as Record<string, string>;
const lines = readFileSync(join(dir, "records.ndjson"), "utf8").trim().split("\n");

async function call(method: string, path: string, body?: BodyInit, type = "application/json") {
  const res = await fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(body ? { "content-type": type } : {}) },
    body,
  });
  const text = await res.text();
  let json: any;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text.slice(0, 500) };
  }
  return { status: res.status, json };
}

const fail = (what: string, r: { status: number; json: any }) => {
  console.error(`${what}: ${r.status} ${JSON.stringify(r.json).slice(0, 2000)}`);
  process.exit(1);
};

// What the head holds, so records we no longer have are deleted.
const collection = await call("GET", "");
if (collection.status !== 200) fail(`reading ${target} (does the collection exist?)`, collection);
const headKeys = new Set<string>();
const head = { status: collection.json.head ? 200 : 404 };
for (let cursor = ""; collection.json.head;) {
  const page = await call(
    "GET",
    `/versions/latest/manifest?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
  );
  if (page.status !== 200) fail("reading the head's manifest", page);
  for (const r of page.json.records ?? []) headKeys.add(`${r.type}/${r.id}`);
  if (!page.json.pagination?.hasMore) break;
  cursor = page.json.pagination.nextCursor;
}
const mine = new Set(lines.map((l) => JSON.parse(l)).map((r) => `${r.type}/${r.id}`));
const deletes = [...headKeys]
  .filter((k) => !mine.has(k))
  .map((k) => ({ type: k.split("/")[0], id: k.slice(k.indexOf("/") + 1) }));

console.log(
  `${target}: ${lines.length} records, ${Object.keys(files).length} files, ${deletes.length} deletes; head ${head.status === 200 ? "found" : "none (first version)"}`,
);
if (dryRun) process.exit(0);

const open = await call(
  "POST",
  "/push",
  JSON.stringify({ schemas, metadata, message, app_id: "dotpublic-www" }),
);
if (open.status !== 200) fail("opening the session", open);
const { session_id: sid, limits } = open.json as {
  session_id: string;
  limits: { batch_bytes: number; batch_lines: number };
};

async function upload(path: string, rows: string[]) {
  let batch: string[] = [];
  let bytes = 0;
  const flush = async () => {
    if (!batch.length) return;
    const r = await call("POST", path, batch.join("\n") + "\n", "application/x-ndjson");
    if (r.status !== 200) fail(`uploading ${path}`, r);
    batch = [];
    bytes = 0;
  };
  for (const row of rows) {
    const n = Buffer.byteLength(row) + 1;
    if (batch.length >= limits.batch_lines || bytes + n > limits.batch_bytes) await flush();
    batch.push(row);
    bytes += n;
  }
  await flush();
}

await upload(`/push/${sid}/records`, lines);
if (deletes.length)
  await upload(
    `/push/${sid}/deletes`,
    deletes.map((d) => JSON.stringify(d)),
  );

// Upload the files the commit says it lacks, then commit again.
let commit = await call("POST", `/push/${sid}/commit?async=true`);
for (let attempt = 0; attempt < 3; attempt++) {
  while (commit.status === 202 || commit.json.status === "committing") {
    await new Promise((r) => setTimeout(r, 2000));
    const s = await call("GET", `/push/${sid}`);
    commit =
      s.json.status === "committed"
        ? { status: 201, json: s.json.result }
        : s.json.status === "failed" || s.json.status === "open"
          ? { status: 422, json: s.json.error }
          : s;
  }
  const needed: string[] = commit.json?.filesNeeded ?? [];
  if (commit.status !== 422 || !needed.length) break;
  for (const hash of needed) {
    const rel = files[hash];
    if (!rel) fail(`file ${hash} is needed but not in files.json`, commit);
    const r = await call(
      "PUT",
      `/files/${hash}`,
      readFileSync(join(dir, rel)),
      "application/octet-stream",
    );
    if (r.status !== 201 && r.status !== 200) fail(`uploading file ${hash}`, r);
  }
  console.log(`uploaded ${needed.length} files`);
  commit = await call("POST", `/push/${sid}/commit?async=true`);
}
if (commit.status === 409 && /changes nothing/i.test(JSON.stringify(commit.json))) {
  console.log("nothing changed; no new version");
  process.exit(0);
}
if (commit.status !== 201) fail("committing", commit);
console.log(
  `pushed ${target} ${commit.json.semver} ${commit.json.hash}: ${JSON.stringify(commit.json.changes)}`,
);
