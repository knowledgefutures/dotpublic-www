// The public site: pages rendered from what's published, cached at the edge per release
// (architecture.md, "rendered once per release").

import { and, asc, eq, inArray } from "drizzle-orm";
import manifest from "../../dist/client/.vite/manifest.json";
import { buildHistory, type Change, type Part } from "../site/history.ts";
import { IMAGE_WIDTHS, Site, type Rec, type Route } from "../site/model.ts";
import { render, type Rendered } from "../site/render.tsx";
import type { Ctx } from "../site/views/types.ts";
import * as t from "./db/schema.ts";
import type { AppContext, Env } from "./env.ts";
import {
  ASSET_HASH_SQL,
  db,
  getHead,
  getLive,
  readDb,
  replica,
  type Db,
  type Head,
} from "./mirror.ts";

const entry = (manifest as Record<string, { file: string; css?: string[] }>)[
  "site/client/site.ts"
]!;
export const ASSETS = { js: `/${entry.file}`, css: `/${entry.css![0]}` };
/** The site assets' build (their fingerprints); the Worker's version id is added per request. */
const BUILD = `${entry.file}${entry.css![0]}`.replace(/assets\/site-|\.(js|css)|[^A-Za-z0-9]/g, "");

/** Every response from the Worker gets these; static assets get them from public/_headers. */
export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy":
    "default-src 'self'; img-src 'self'; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; upgrade-insecure-requests",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy":
    "camera=(), microphone=(), geolocation=(), interest-cohort=(), browsing-topics=()",
  "cross-origin-opener-policy": "same-origin",
};

// ── The published snapshot, per isolate ────────────────────────────────────────

/** What the site is showing: its latest release, and the Underlay head it relates to. */
export type Current = { live: number; head: Head | null; key: string };
let current: { value: Current | null; at: number } | null = null;
let snapshot: { key: string; site: Site } | null = null;

/** Re-read from D1 at most every few seconds per isolate. */
export async function currentState(d: Db): Promise<Current | null> {
  if (current && Date.now() - current.at < 5000) return current.value;
  const value = await readState(d);
  current = { value, at: Date.now() };
  return value;
}

/** The release and head, read now. */
async function readState(d: Db): Promise<Current | null> {
  const [live, head] = await Promise.all([getLive(d), getHead(d)]);
  return live || head
    ? {
        live: live?.release ?? 0,
        head,
        key: `${live?.release ?? 0}.${head?.hash.slice(5, 17) ?? "none"}`,
      }
    : null;
}
export const forgetState = () => {
  current = null;
};

/** The published records, each marked with whether its current text is in the Underlay head. */
export async function publishedRecords(d: Db): Promise<Rec[]> {
  const rows = await d
    .select({
      type: t.records.type,
      id: t.records.id,
      data: t.records.data,
      hash: t.records.hash,
      pushed: t.underlay.hash,
    })
    .from(t.records)
    .leftJoin(
      t.underlay,
      and(eq(t.underlay.type, t.records.type), eq(t.underlay.id, t.records.id)),
    );
  return rows.map((r) => ({
    type: r.type,
    id: r.id,
    data: r.data,
    hash: r.hash,
    pushed: r.pushed === r.hash,
  }));
}

export async function publishedSite(d: Db, s: Current): Promise<Site> {
  if (snapshot?.key === s.key) return snapshot.site;
  const site = new Site(await publishedRecords(d));
  snapshot = { key: s.key, site };
  return site;
}

export function ctxFor(env: Env, site: Site, version: Head | null): Ctx {
  return {
    site,
    version,
    collection: env.UNDERLAY_COLLECTION,
    underlayWeb: env.UNDERLAY_URL,
    canonical: env.CANONICAL_URL,
    assets: ASSETS,
  };
}

/** History for a history page: its record and, for a Page, each section's, from `changes`. */
export function historyLoader(d: Db, site: Site) {
  return async (route: Extract<Route, { kind: "history" }>) => {
    const parts: Part[] = [{ type: route.type, id: route.id, label: route.title }];
    if (route.type === "Page") {
      const page = site.get("Page", route.id);
      if (page)
        for (const { id, section } of site.sections(page))
          parts.push({ type: "Section", id, label: section.heading ?? id });
    }
    const rows = await d
      .select({
        release: t.changes.release,
        type: t.changes.type,
        id: t.changes.id,
        change: t.changes.change,
        hash: t.changes.hash,
        data: t.changes.data,
        createdAt: t.releases.createdAt,
        note: t.releases.note,
        by: t.releases.userName,
        semver: t.releases.semver,
        versionAt: t.versions.createdAt,
      })
      .from(t.changes)
      .innerJoin(t.releases, eq(t.releases.id, t.changes.release))
      .leftJoin(t.versions, eq(t.versions.semver, t.releases.semver))
      .where(
        inArray(
          t.changes.id,
          parts.map((p) => p.id),
        ),
      )
      .orderBy(asc(t.releases.id));
    const of = (type: string, id: string): Change[] =>
      rows.filter((r) => r.type === type && r.id === id);
    return buildHistory(site, parts, of);
  };
}

export function respond(r: Rendered, extra: Record<string, string> = {}): Response {
  if (r.kind === "redirect")
    return new Response(null, {
      status: 301,
      headers: { location: r.location, ...SECURITY_HEADERS },
    });
  const type = r.kind === "html" ? "text/html; charset=utf-8" : r.type;
  return new Response(r.kind === "html" ? r.html : r.body, {
    status: r.kind === "html" ? r.status : 200,
    headers: { "content-type": type, ...SECURITY_HEADERS, ...extra },
  });
}

/** GET a public page: from the edge cache if this version has rendered it, else render and cache it. */
export async function servePage(c: AppContext): Promise<Response> {
  const url = new URL(c.req.url);
  const d = readDb(c.env);
  const s = await currentState(d);
  if (!s)
    return new Response("This site is starting up: its content hasn't been loaded yet.", {
      status: 503,
      headers: { "retry-after": "60" },
    });

  // A page changes when the content does (a release, or a push changing what's in Underlay)
  // or the code does (the build, whose asset names change with it): all are in the key.
  const build = `${BUILD}${c.env.CF_VERSION?.id?.slice(0, 8) ?? ""}`;
  const etag = `"${s.key}-${build}"`;
  const browser = { etag, "cache-control": "public, max-age=0, must-revalidate" };
  if (c.req.header("if-none-match") === etag)
    return new Response(null, { status: 304, headers: browser });

  const key = new Request(`${url.origin}${url.pathname}?v=${s.key}&b=${build}`);
  // The DOM lib (for the admin) hides Workers' caches.default from the types; it is there at runtime.
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(key);
  if (hit) {
    const res = new Response(hit.body, hit);
    for (const [k, v] of Object.entries(browser)) res.headers.set(k, v);
    return res;
  }

  // What's rendered is cached under this key for good, so it has to be read at exactly this
  // release: a replica a moment behind a publish reads from the primary instead. (A session's
  // reads never go backwards, so checking once covers the rest.)
  const r = (await readState(d))?.key === s.key ? d : db(c.env);
  const site = await publishedSite(r, s);
  const indexable = c.env.CANONICAL_URL === c.env.APP_URL;
  const rendered = await render(ctxFor(c.env, site, s.head), url.pathname, historyLoader(r, site), {
    indexable,
  });
  const res = respond(rendered, browser);
  if (rendered.kind !== "redirect" && res.status === 200) {
    // The edge copy never goes stale: a new version or build is a new key.
    const stored = new Response(res.clone().body, res);
    stored.headers.set("cache-control", "public, max-age=31536000, immutable");
    c.executionCtx.waitUntil(cache.put(key, stored));
  }
  return res;
}

// ── Files and images ────────────────────────────────────────────────────────────

const FORMATS: Record<string, ImageOutputOptions["format"]> = {
  avif: "image/avif",
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
};
const HASH = /^[0-9a-f]{64}$/;
/** Content-addressed and never changing: a resized variant of a given file. */
const FOREVER = "public, max-age=31536000, immutable";
/** A file as its record describes it (its type can be corrected), and old paths. */
const A_DAY = "public, max-age=86400";

/** Raster images: what the Images binding resizes. */
const RASTER = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);
/** Types a browser shows rather than saves. Any other file downloads. */
const shownInline = (type: string) =>
  RASTER.has(type) ||
  type === "image/svg+xml" ||
  type === "application/pdf" ||
  type === "text/plain" ||
  /^(audio|video)\/[a-z0-9][a-z0-9.+-]*$/.test(type);
/**
 * Files can be anything an editor uploads, or anything pushed to the collection, so none
 * may act as part of the site: each is its own sandboxed document (no scripts, no access to
 * the site's pages, cookies or admin), and a type a browser would run (HTML, JavaScript,
 * XML and the rest) downloads as plain bytes, so it can't be loaded as a script either.
 */
const FILE_CSP =
  "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";

const baseType = (t: string | null | undefined) => (t ?? "").split(";")[0]!.trim().toLowerCase();

export function fileHeaders(
  mediaType: string | null | undefined,
  fileName: string | null | undefined,
  cacheControl: string,
): Record<string, string> {
  const type = baseType(mediaType);
  const inline = shownInline(type);
  const name = (fileName ?? "").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
  return {
    ...SECURITY_HEADERS,
    "content-security-policy": FILE_CSP,
    "content-type": !inline
      ? "application/octet-stream"
      : type === "text/plain"
        ? "text/plain; charset=utf-8"
        : type,
    ...(inline ? {} : { "content-disposition": `attachment; filename="${name}"` }),
    "cache-control": cacheControl,
  };
}

/**
 * Files and images from the edge cache, else from R2 (and kept at the edge). The path names
 * the bytes, so the path is the key.
 */
async function edgeCached(c: AppContext, make: () => Promise<Response | null>) {
  const url = new URL(c.req.url);
  const key = new Request(`${url.origin}${url.pathname}`);
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await make();
  if (!res) return c.notFound();
  if (res.status === 200 && !res.headers.get("cache-control")?.includes("no-store"))
    c.executionCtx.waitUntil(cache.put(key, res.clone()));
  return res;
}

/** An original file by its SHA-256. */
export const serveFile = (c: AppContext) =>
  edgeCached(c, async () => {
    const hash = c.req.param("hash")!;
    if (!HASH.test(hash)) return null;
    const obj = await c.env.FILES.get(`files/${hash}`);
    if (!obj) return null;
    const asset = await assetInfo(c.env, hash);
    return new Response(obj.body, {
      headers: {
        ...fileHeaders(asset?.type ?? obj.httpMetadata?.contentType, asset?.name, A_DAY),
        etag: `"${hash}"`,
      },
    });
  });

/**
 * A resized raster image: made with the Images binding on first request, then kept in R2
 * and at the edge. Anything that isn't a raster image has no variants.
 */
export const serveVariant = (c: AppContext) =>
  edgeCached(c, async () => {
    const hash = c.req.param("hash")!;
    // `320.v2.png`; the unversioned `320.png` of pages rendered before v2 still answers.
    const m = c.req.param("variant")!.match(/^(\d+)(\.v2)?\.(avif|webp|png|jpg)$/);
    if (!HASH.test(hash) || !m || !IMAGE_WIDTHS.includes(Number(m[1]))) return null;
    const [, width, version = "", ext] = m as [string, string, string | undefined, string];
    const format = FORMATS[ext]!;
    const key = `media/${hash}/${width}${version}.${ext}`;
    const stored = await c.env.FILES.get(key);
    if (stored) return new Response(stored.body, { headers: fileHeaders(format, null, FOREVER) });
    const original = await c.env.FILES.get(`files/${hash}`);
    if (!original) return null;
    const type = baseType(
      (await assetInfo(c.env, hash))?.type ?? original.httpMetadata?.contentType,
    );
    if (!RASTER.has(type)) {
      await original.body.cancel();
      return null;
    }
    const resized = await resize(c.env, original, Number(width), format).catch(
      (e) => (console.error("resize failed", e), null),
    );
    if (!resized) {
      // Resizing unavailable: the original, heavier but never a broken image, and not kept.
      const again = await c.env.FILES.get(`files/${hash}`);
      return again
        ? new Response(again.body, { headers: fileHeaders(type, null, "public, max-age=300") })
        : null;
    }
    c.executionCtx.waitUntil(
      c.env.FILES.put(key, resized, { httpMetadata: { contentType: format } }),
    );
    return new Response(resized, { headers: fileHeaders(format, null, FOREVER) });
  });

async function resize(
  env: Env,
  original: R2ObjectBody,
  width: number,
  format: ImageOutputOptions["format"],
) {
  // A quality makes the Images binding compress lossily, PNG included (to 256 colours), so
  // PNG gets none: logos and diagrams stay sharp. Photos come as AVIF, WebP, or JPEG.
  const quality = { "image/avif": 65, "image/webp": 82, "image/jpeg": 85 }[format as string];
  const out = await env.IMAGES.input(original.body)
    .transform({ width, fit: "scale-down" })
    .output(quality ? { format, quality } : { format });
  return out.response().arrayBuffer();
}

/** The earlier site's image paths (/img/people/…) keep working: each Asset remembers its path. */
export const serveOldPath = (c: AppContext) =>
  edgeCached(c, async () => {
    const path = new URL(c.req.url).pathname;
    const row = await replica(c.env)
      .prepare(
        `select ${ASSET_HASH_SQL} as f, json_extract(data, '$.mediaType') as t, json_extract(data, '$.file.fileName') as n from records where type = 'Asset' and json_extract(data, '$.path') = ?`,
      )
      .bind(path)
      .first<{ f: string; t: string; n: string | null }>();
    if (!row?.f || !HASH.test(row.f)) return null;
    const obj = await c.env.FILES.get(`files/${row.f}`);
    return obj ? new Response(obj.body, { headers: fileHeaders(row.t, row.n, A_DAY) }) : null;
  });

/** The published Asset record for a file: its media type and the name a download takes. */
async function assetInfo(env: Env, hash: string) {
  const row = await replica(env)
    .prepare(
      `select json_extract(data, '$.mediaType') as t, json_extract(data, '$.file.fileName') as n from records where type = 'Asset' and ${ASSET_HASH_SQL} = ? order by id limit 1`,
    )
    .bind(hash)
    .first<{ t: string | null; n: string | null }>();
  return row ? { type: row.t, name: row.n } : null;
}
