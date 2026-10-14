// The public site: pages rendered from the published mirror, cached at the edge per
// collection version (architecture.md, "rendered once per version").

import { asc, eq, inArray } from "drizzle-orm";
import manifest from "../../dist/client/.vite/manifest.json";
import { buildHistory, type Change, type Part } from "../site/history.ts";
import { IMAGE_WIDTHS, Site, type Rec, type Route } from "../site/model.ts";
import { render, type Rendered } from "../site/render.tsx";
import type { Ctx } from "../site/views/types.ts";
import * as t from "./db/schema.ts";
import type { AppContext, Env } from "./env.ts";
import { db, getHead, type Db, type Head } from "./mirror.ts";

const entry = (manifest as Record<string, { file: string; css?: string[] }>)[
  "site/client/site.ts"
]!;
export const ASSETS = { js: `/${entry.file}`, css: `/${entry.css![0]}` };
/** Identifies this build: its fingerprinted asset names change whenever the code that renders does. */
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

let head: { value: Head | null; at: number } | null = null;
let snapshot: { hash: string; site: Site } | null = null;

/** The head, re-read from D1 at most every few seconds per isolate. */
export async function currentHead(d: Db, fresh = false): Promise<Head | null> {
  if (!fresh && head && Date.now() - head.at < 5000) return head.value;
  head = { value: await getHead(d), at: Date.now() };
  return head.value;
}
export const forgetHead = () => {
  head = null;
};

export async function publishedRecords(d: Db): Promise<Rec[]> {
  return (await d.select().from(t.records)).map((r) => ({
    type: r.type,
    id: r.id,
    data: r.data,
    hash: r.hash,
  }));
}

export async function publishedSite(d: Db, h: Head): Promise<Site> {
  if (snapshot?.hash === h.hash) return snapshot.site;
  const site = new Site(await publishedRecords(d));
  snapshot = { hash: h.hash, site };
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
        semver: t.changes.semver,
        type: t.changes.type,
        id: t.changes.id,
        change: t.changes.change,
        hash: t.changes.hash,
        data: t.changes.data,
        seq: t.versions.seq,
        createdAt: t.versions.createdAt,
        message: t.versions.message,
      })
      .from(t.changes)
      .innerJoin(t.versions, eq(t.versions.semver, t.changes.semver))
      .where(
        inArray(
          t.changes.id,
          parts.map((p) => p.id),
        ),
      )
      .orderBy(asc(t.versions.seq));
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
  const d = db(c.env);
  const h = await currentHead(d);
  if (!h)
    return new Response("This site is starting up: its content hasn't been loaded yet.", {
      status: 503,
      headers: { "retry-after": "60" },
    });

  // A page changes when the content does (the version) or the code does (the build, whose
  // asset names change with it), so both are in the ETag and the cache key.
  const etag = `"${h.hash.slice(5, 17)}-${BUILD}"`;
  const browser = { etag, "cache-control": "public, max-age=0, must-revalidate" };
  if (c.req.header("if-none-match") === etag)
    return new Response(null, { status: 304, headers: browser });

  const key = new Request(
    `${url.origin}${url.pathname}?v=${encodeURIComponent(h.hash)}&b=${BUILD}`,
  );
  // The DOM lib (for the admin) hides Workers' caches.default from the types; it is there at runtime.
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(key);
  if (hit) {
    const res = new Response(hit.body, hit);
    for (const [k, v] of Object.entries(browser)) res.headers.set(k, v);
    return res;
  }

  const site = await publishedSite(d, h);
  const indexable = c.env.CANONICAL_URL === c.env.APP_URL;
  const rendered = await render(ctxFor(c.env, site, h), url.pathname, historyLoader(d, site), {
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
const IMMUTABLE = { "cache-control": "public, max-age=31536000, immutable", ...SECURITY_HEADERS };

/** An original file by its SHA-256. */
export async function serveFile(c: AppContext): Promise<Response> {
  const hash = c.req.param("hash")!;
  if (!/^[0-9a-f]{64}$/.test(hash)) return c.notFound();
  const obj = await c.env.FILES.get(`files/${hash}`);
  if (!obj) return c.notFound();
  const type = await assetType(c.env, hash);
  return new Response(obj.body, {
    headers: {
      "content-type": type ?? "application/octet-stream",
      etag: `"${hash}"`,
      ...IMMUTABLE,
    },
  });
}

/** A resized variant: made with the Images binding on first request, then kept in R2. */
export async function serveVariant(c: AppContext): Promise<Response> {
  const hash = c.req.param("hash")!;
  const m = c.req.param("variant")!.match(/^(\d+)\.(avif|webp|png|jpg)$/);
  if (!/^[0-9a-f]{64}$/.test(hash) || !m || !IMAGE_WIDTHS.includes(Number(m[1])))
    return c.notFound();
  const [, width, ext] = m as [string, string, string];
  const key = `media/${hash}/${width}.${ext}`;
  const stored = await c.env.FILES.get(key);
  if (stored)
    return new Response(stored.body, { headers: { "content-type": FORMATS[ext]!, ...IMMUTABLE } });
  const original = await c.env.FILES.get(`files/${hash}`);
  if (!original) return c.notFound();
  // If resizing isn't available, serve the original: heavier, but never a broken image.
  const resized = await resize(c.env, original, Number(width), FORMATS[ext]!).catch(
    (e) => (console.error("resize failed", e), null),
  );
  if (!resized) {
    const again = await c.env.FILES.get(`files/${hash}`);
    return new Response(again!.body, {
      headers: {
        "content-type":
          again!.httpMetadata?.contentType ??
          (await assetType(c.env, hash)) ??
          "application/octet-stream",
        "cache-control": "public, max-age=300",
        ...SECURITY_HEADERS,
      },
    });
  }
  c.executionCtx.waitUntil(
    c.env.FILES.put(key, resized, { httpMetadata: { contentType: FORMATS[ext]! } }),
  );
  return new Response(resized, { headers: { "content-type": FORMATS[ext]!, ...IMMUTABLE } });
}

async function resize(
  env: Env,
  original: R2ObjectBody,
  width: number,
  format: ImageOutputOptions["format"],
) {
  const out = await env.IMAGES.input(original.body)
    .transform({ width, fit: "scale-down" })
    .output({ format, quality: format === "image/avif" ? 55 : 80 });
  return out.response().arrayBuffer();
}

/** The earlier site's image paths (/img/people/…) keep working: each Asset remembers its path. */
export async function serveOldPath(c: AppContext): Promise<Response | null> {
  const path = new URL(c.req.url).pathname;
  const row = await c.env.DB.prepare(
    `select json_extract(data, '$.file."$file"') as f, json_extract(data, '$.mediaType') as t from records where type = 'Asset' and json_extract(data, '$.path') = ?`,
  )
    .bind(path)
    .first<{ f: string; t: string }>();
  const obj = row?.f ? await c.env.FILES.get(`files/${row.f.slice(7)}`) : null;
  return obj ? new Response(obj.body, { headers: { "content-type": row!.t, ...IMMUTABLE } }) : null;
}

async function assetType(env: Env, hash: string) {
  const row = await env.DB.prepare(
    `select json_extract(data, '$.mediaType') as t from records where type = 'Asset' and json_extract(data, '$.file."$file"') = ?`,
  )
    .bind(`sha256:${hash}`)
    .first<{ t: string }>();
  return row?.t ?? null;
}
