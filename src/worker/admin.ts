// The admin API (/api/admin/*). Editors write drafts; publish puts them on the site; push
// sends what's published to Underlay. Every route needs a signed-in editor or admin.

import { Validator } from "@cfworker/json-schema";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { assetRef } from "../shared/asset-ref.ts";
import { recordHash, sha256Hex } from "../shared/canonical.ts";
import { sitePath } from "../shared/paths.ts";
import { schemas } from "../shared/schema.ts";
import { Site, type Rec } from "../site/model.ts";
import { render } from "../site/render.tsx";
import * as t from "./db/schema.ts";
import type { AppEnv, Env } from "./env.ts";
import {
  db,
  getHead,
  getPushMode,
  getState,
  pending,
  setState,
  type Db,
  type PushMode,
} from "./mirror.ts";
import { lastInvited, revokeInvitation, sendInvitation } from "./invitations.ts";
import { conflicts, publish, push, PublishError } from "./publish.ts";
import { ctxFor, forgetState, publishedRecords, respond } from "./public.ts";
import { sync } from "./sync.ts";
import { laterChanges, undoRelease, unpublish } from "./undo.ts";

const types = schemas as Record<string, Record<string, any>>;

/** A short human label for a record, for lists and pickers. */
export function labelOf(
  type: string,
  data: Record<string, any> | null | undefined,
  id: string,
): string {
  if (!data) return id;
  if (type === "Instrument") return `${data.issuer} | ${data.title}`;
  if (type === "Asset") return data.alt?.en ?? data.path ?? id;
  return data.title ?? data.name ?? data.heading ?? data.siteName ?? id;
}

const validate = (type: string, data: unknown) => {
  const res = new Validator(types[type] as never, "7", false).validate(data);
  return res.valid
    ? []
    : res.errors.map((e) => `${e.instanceLocation.replace(/^#/, "") || "/"} ${e.error}`);
};

/** The published records with the drafts laid over them: what a publish would produce. */
async function draftRecords(d: Db): Promise<Rec[]> {
  const byKey = new Map((await publishedRecords(d)).map((r) => [`${r.type}/${r.id}`, r]));
  for (const dr of await d.select().from(t.drafts)) {
    if (dr.data === null) byKey.delete(`${dr.type}/${dr.id}`);
    else byKey.set(`${dr.type}/${dr.id}`, { type: dr.type, id: dr.id, data: dr.data });
  }
  return [...byKey.values()];
}

export const admin = new Hono<AppEnv>();

admin.use("*", async (c, next) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "Sign in first." }, 401);
  if (user.role === "none")
    return c.json({ error: "Your account doesn't have editing access yet. Ask an admin." }, 403);
  await next();
});

admin.get("/me", (c) => c.json(c.get("user")));

type DraftRow = { type: string; id: string; data: Record<string, any> | null };

/**
 * What a draft is published with: a section goes with its page, so an edit across a page's
 * sections is published (or left) whole; anything else stands alone.
 */
function draftGroup(
  dr: DraftRow,
  drafts: DraftRow[],
  published: Map<string, Record<string, any>>,
): { type: string; id: string; label: string } {
  const data = dr.data ?? published.get(`${dr.type}/${dr.id}`);
  const page = dr.type === "Section" && typeof data?.page === "string" ? data.page : null;
  if (!page) return { type: dr.type, id: dr.id, label: labelOf(dr.type, data, dr.id) };
  const pageDraft = drafts.find((x) => x.type === "Page" && x.id === page);
  return {
    type: "Page",
    id: page,
    label: labelOf("Page", pageDraft?.data ?? published.get(`Page/${page}`), page),
  };
}

admin.get("/overview", async (c) => {
  const d = db(c.env);
  const drafts = await d.select().from(t.drafts).orderBy(desc(t.drafts.updatedAt));
  const users = new Map((await d.select().from(t.users)).map((u) => [u.id, u.name]));
  const published = new Map(
    (
      await d
        .select({ type: t.records.type, id: t.records.id, data: t.records.data })
        .from(t.records)
    ).map((r) => [`${r.type}/${r.id}`, r.data]),
  );
  const waiting = await pending(c.env);
  return c.json({
    head: await getHead(d),
    lastSync: await getState(d, "lastSync"),
    lastPush: await getState(d, "lastPush"),
    pushMode: await getPushMode(d),
    pending: waiting.map((p) => ({
      type: p.type,
      id: p.id,
      change: p.change,
      label: labelOf(p.type, p.data ?? null, p.id),
    })),
    pullConflicts: (await getState<string[]>(d, "conflicts")) ?? [],
    releases: await d.select().from(t.releases).orderBy(desc(t.releases.id)).limit(12),
    collection: {
      name: c.env.UNDERLAY_COLLECTION,
      url: `${c.env.UNDERLAY_URL}/${c.env.UNDERLAY_COLLECTION}`,
      ...(await getState<Record<string, unknown>>(d, "collection")),
    },
    drafts: drafts.map((dr) => ({
      type: dr.type,
      id: dr.id,
      label: labelOf(dr.type, dr.data ?? published.get(`${dr.type}/${dr.id}`), dr.id),
      group: draftGroup(dr, drafts, published),
      kind: dr.data === null ? "delete" : dr.baseHash ? "change" : "new",
      // A new page's address: it goes live there when published.
      path: !dr.baseHash ? sitePath(dr.type, dr.data) : null,
      updatedBy: users.get(dr.updatedBy) ?? dr.updatedBy,
      updatedAt: dr.updatedAt,
      problems: dr.data ? validate(dr.type, dr.data) : [],
    })),
    conflicts: await conflicts(d),
    versions: await d.select().from(t.versions).orderBy(desc(t.versions.seq)).limit(10),
  });
});

admin.get("/schemas", (c) => c.json(schemas));

/** One type's records, published and drafted, labelled, each as it would be published. */
admin.get("/records/:type", async (c) => {
  const type = c.req.param("type");
  if (!types[type]) return c.json({ error: "No such type" }, 404);
  const d = db(c.env);
  const rows = await d.select().from(t.records).where(eq(t.records.type, type));
  const drafts = new Map(
    (await d.select().from(t.drafts).where(eq(t.drafts.type, type))).map((r) => [r.id, r]),
  );
  const out = rows.map((r) => {
    const dr = drafts.get(r.id);
    const data = dr ? dr.data : r.data;
    return {
      id: r.id,
      label: labelOf(type, data ?? r.data, r.id),
      locale: (data ?? r.data).locale ?? null,
      draft: dr ? (dr.data === null ? "delete" : "change") : null,
      data: data ?? r.data,
    };
  });
  for (const [id, dr] of drafts)
    if (!rows.some((r) => r.id === id) && dr.data)
      out.push({
        id,
        label: labelOf(type, dr.data, id),
        locale: dr.data.locale ?? null,
        draft: "new",
        data: dr.data,
      });
  return c.json(out.sort((a, b) => a.label.localeCompare(b.label)));
});

admin.get("/records/:type/:id", async (c) => {
  const { type, id } = c.req.param();
  const d = db(c.env);
  const pub = await d
    .select()
    .from(t.records)
    .where(and(eq(t.records.type, type), eq(t.records.id, id)))
    .get();
  const dr = await d
    .select()
    .from(t.drafts)
    .where(and(eq(t.drafts.type, type), eq(t.drafts.id, id)))
    .get();
  if (!pub && !dr) return c.json({ error: "Not found" }, 404);
  return c.json({
    type,
    id,
    published: pub?.data ?? null,
    hash: pub?.hash ?? null,
    draft: dr ? { data: dr.data, baseHash: dr.baseHash, updatedAt: dr.updatedAt } : null,
  });
});

type DraftWrite = { type: string; id: string; data: Record<string, unknown> | null };
/** A burst of saves from the same person on the same record is one entry in the activity log. */
const AUDIT_QUIET_MS = 10 * 60 * 1000;

/**
 * Save drafts, all or none. The base is the published record as it was when editing began.
 * A draft that has come back to exactly what's published is dropped: there's nothing to
 * publish.
 */
async function saveDrafts(env: Env, userId: string, writes: DraftWrite[]) {
  const d = db(env);
  const now = new Date().toISOString();
  const statements = [];
  const problems: Record<string, string[]> = {};
  for (const { type, id, data } of writes) {
    const isDraft = and(eq(t.drafts.type, type), eq(t.drafts.id, id));
    const existing = await d.select().from(t.drafts).where(isDraft).get();
    const pub = await d
      .select({ hash: t.records.hash })
      .from(t.records)
      .where(and(eq(t.records.type, type), eq(t.records.id, id)))
      .get();
    problems[`${type}/${id}`] = data ? validate(type, data) : [];
    if (data && pub && (await recordHash(type, id, data)) === pub.hash) {
      if (existing) statements.push(d.delete(t.drafts).where(isDraft));
      continue;
    }
    statements.push(
      d
        .insert(t.drafts)
        .values({
          type,
          id,
          data,
          baseHash: existing ? existing.baseHash : (pub?.hash ?? null),
          updatedBy: userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [t.drafts.type, t.drafts.id],
          set: { data, updatedBy: userId, updatedAt: now },
        }),
    );
    const quiet =
      existing &&
      existing.updatedBy === userId &&
      (existing.data === null) === (data === null) &&
      Date.parse(now) - Date.parse(existing.updatedAt) < AUDIT_QUIET_MS;
    if (!quiet)
      statements.push(
        d.insert(t.audit).values({
          userId,
          action: data === null ? "draft-delete" : "draft-save",
          detail: { type, id },
        }),
      );
  }
  const [first, ...rest] = statements;
  if (first) await d.batch([first, ...rest]);
  return problems;
}

/**
 * A draft may be incomplete (a required field still empty), but not the wrong shape: the
 * admin and its previews build the site from drafts, and a field of the wrong type would
 * stop them working for everyone.
 */
const wrongTypes = (type: string, data: unknown) =>
  new Validator(types[type] as never, "7", false)
    .validate(data)
    .errors.filter((e) => e.keyword === "type")
    .map((e) => `${e.instanceLocation.replace(/^#/, "") || "/"} ${e.error}`);

const badWrite = (w: DraftWrite) =>
  !types[w.type]
    ? `No such type: ${w.type}`
    : typeof w.id !== "string" || !w.id.trim() || /[\s/]/.test(w.id)
      ? "Ids can't contain spaces or slashes."
      : w.data !== null && (typeof w.data !== "object" || Array.isArray(w.data))
        ? "A draft's data has to be an object."
        : w.data && wrongTypes(w.type, w.data).length
          ? `Wrong type: ${wrongTypes(w.type, w.data).join("; ")}`
          : null;

/** Save one draft. */
admin.put("/drafts/:type/:id", async (c) => {
  const { type, id } = c.req.param();
  const { data } = (await c.req.json()) as { data: Record<string, unknown> | null };
  const bad = badWrite({ type, id, data });
  if (bad) return c.json({ error: bad }, 422);
  const problems = await saveDrafts(c.env, c.get("user")!.id, [{ type, id, data }]);
  return c.json({ ok: true, problems: problems[`${type}/${id}`] ?? [] });
});

/** Save several drafts at once, all or none: a page and its sections, as the editor saves them. */
admin.put("/drafts", async (c) => {
  const { drafts } = (await c.req.json()) as { drafts: DraftWrite[] };
  if (!Array.isArray(drafts) || drafts.length > 200)
    return c.json({ error: "Send up to 200 drafts." }, 422);
  const bad = drafts.map(badWrite).find(Boolean);
  if (bad) return c.json({ error: bad }, 422);
  return c.json({ ok: true, problems: await saveDrafts(c.env, c.get("user")!.id, drafts) });
});

admin.delete("/drafts/:type/:id", async (c) => {
  const { type, id } = c.req.param();
  const d = db(c.env);
  await d.delete(t.drafts).where(and(eq(t.drafts.type, type), eq(t.drafts.id, id)));
  await d
    .insert(t.audit)
    .values({ userId: c.get("user")!.id, action: "draft-discard", detail: { type, id } });
  return c.json({ ok: true });
});

/** Pages grouped by translation, every language side by side. */
admin.get("/pages", async (c) => {
  const d = db(c.env);
  const records = await draftRecords(d);
  const drafts = new Map(
    (await d.select().from(t.drafts)).map((dr) => [
      `${dr.type}/${dr.id}`,
      dr.data === null ? "delete" : dr.baseHash ? "change" : "new",
    ]),
  );
  type Group = {
    group: string;
    type: string;
    route: string;
    items: Record<
      string,
      { id: string; title: string; status: string | null; draft: string | null }
    >;
  };
  const groups = new Map<string, Group>();
  for (const r of records) {
    if (!["Page", "Standard", "NewsItem"].includes(r.type)) continue;
    const data = r.data as Record<string, any>;
    const group = data.translationOf ?? r.id;
    const route =
      r.type === "Page"
        ? data.route
        : r.type === "Standard"
          ? `/standards/${data.slug}/`
          : `/news/${data.slug}/`;
    const g: Group = groups.get(`${r.type}/${group}`) ?? { group, type: r.type, route, items: {} };
    if (data.locale === "en") g.route = route;
    g.items[data.locale] = {
      id: r.id,
      title: labelOf(r.type, data, r.id),
      status: data.translationStatus ?? null,
      draft: drafts.get(`${r.type}/${r.id}`) ?? null,
    };
    groups.set(`${r.type}/${group}`, g);
  }
  const site = new Site(records);
  return c.json({
    locales: site.locales,
    languages: site.languages(),
    groups: [...groups.values()].sort(
      (a, b) => a.type.localeCompare(b.type) || a.route.localeCompare(b.route),
    ),
  });
});

/** Upload a file: stored in R2 by its SHA-256, ready for an Asset record. */
admin.post("/upload", async (c) => {
  const bytes = await c.req.arrayBuffer();
  if (!bytes.byteLength) return c.json({ error: "Empty file" }, 422);
  if (bytes.byteLength > 20 * 1024 * 1024)
    return c.json({ error: "Files are limited to 20 MB." }, 413);
  // Any kind of file may be uploaded; how it's served is decided by public.ts fileHeaders,
  // never by this claim, which is only kept if it's a well-formed type.
  const claimed = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  const mediaType = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(claimed)
    ? claimed
    : "application/octet-stream";
  const hash = await sha256Hex(bytes);
  await c.env.FILES.put(`files/${hash}`, bytes, { httpMetadata: { contentType: mediaType } });
  await db(c.env)
    .insert(t.audit)
    .values({
      userId: c.get("user")!.id,
      action: "upload",
      detail: { hash, mediaType, bytes: bytes.byteLength },
    });
  return c.json({
    file: assetRef(hash, mediaType, c.req.query("name")?.trim() || undefined),
    mediaType,
    bytes: bytes.byteLength,
    ...dimensions(new Uint8Array(bytes), mediaType),
  });
});

const failure = (e: unknown) =>
  e instanceof PublishError
    ? ({ body: { error: e.message, details: e.details }, status: 422 } as const)
    : ({ body: { error: e instanceof Error ? e.message : String(e) }, status: 502 } as const);

/** Put the drafts on the site. Nothing goes to Underlay. */
admin.post("/publish", async (c) => {
  const { note, only } = (await c.req.json()) as { note: string; only?: string[] };
  if (only !== undefined && (!Array.isArray(only) || !only.every((k) => typeof k === "string")))
    return c.json({ error: "only: a list of Type/id keys." }, 422);
  try {
    const result = await publish(c.env, db(c.env), c.get("user")!, note ?? "", only);
    forgetState();
    return c.json(result);
  } catch (e) {
    const f = failure(e);
    return c.json(f.body, f.status);
  }
});

/**
 * One publish, what it changed, grouped by page as the Publish screen groups drafts, and
 * whether each change can still be undone.
 */
admin.get("/releases/:id", async (c) => {
  const release = Number(c.req.param("id"));
  const d = db(c.env);
  const r = await d.select().from(t.releases).where(eq(t.releases.id, release)).get();
  if (!r) return c.json({ error: "Not found" }, 404);
  const rows = await d.select().from(t.changes).where(eq(t.changes.release, release));
  const published = new Map(
    (
      await d
        .select({ type: t.records.type, id: t.records.id, data: t.records.data })
        .from(t.records)
    ).map((x) => [`${x.type}/${x.id}`, x.data]),
  );
  const later = await laterChanges(d, release);
  const asDrafts = rows.map((x) => ({
    type: x.type,
    id: x.id,
    data: x.data ?? published.get(`${x.type}/${x.id}`) ?? null,
  }));
  const groups = new Map<
    string,
    {
      key: string;
      type: string;
      id: string;
      label: string;
      changes: { type: string; id: string; label: string; change: string; later: number | null }[];
    }
  >();
  for (const [i, x] of rows.entries()) {
    const g = draftGroup(asDrafts[i]!, asDrafts, published);
    const key = `${g.type}/${g.id}`;
    const group = groups.get(key) ?? { key, ...g, changes: [] };
    group.changes.push({
      type: x.type,
      id: x.id,
      label: labelOf(x.type, asDrafts[i]!.data, x.id),
      change: x.change,
      later: later.get(`${x.type}/${x.id}`) ?? null,
    });
    groups.set(key, group);
  }
  return c.json({ ...r, groups: [...groups.values()] });
});

/** Undo some of a publish's changes (`keys`, `Type/id`), as a new publish. */
admin.post("/releases/:id/undo", async (c) => {
  const { keys, note } = (await c.req.json()) as { keys: string[]; note: string };
  if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string"))
    return c.json({ error: "keys: a list of Type/id keys." }, 422);
  try {
    const result = await undoRelease(
      c.env,
      db(c.env),
      c.get("user")!,
      Number(c.req.param("id")),
      keys,
      note ?? "",
    );
    forgetState();
    return c.json(result);
  } catch (e) {
    const f = failure(e);
    return c.json(f.body, f.status);
  }
});

/** Take a page (with its sections) or other record off the site, keeping it as drafts. */
admin.post("/unpublish/:type/:id", async (c) => {
  const { type, id } = c.req.param();
  const { note } = (await c.req.json()) as { note: string };
  try {
    const result = await unpublish(c.env, db(c.env), c.get("user")!, type, id, note ?? "");
    forgetState();
    return c.json(result);
  } catch (e) {
    const f = failure(e);
    return c.json(f.body, f.status);
  }
});

/** Send everything published since the last push to Underlay, as one version. */
admin.post("/push", async (c) => {
  const user = c.get("user")!;
  const { note } = ((await c.req.json().catch(() => ({}))) ?? {}) as { note?: string };
  try {
    const result = await push(
      c.env,
      db(c.env),
      { id: user.id, email: user.email, name: user.name },
      note,
    );
    forgetState();
    return c.json(result ?? { nothing: true });
  } catch (e) {
    const f = failure(e);
    return c.json(f.body, f.status);
  }
});

/** Pushing to Underlay: by hand only (the default), or nightly too. Admins only. */
admin.put("/settings/push-mode", async (c) => {
  const user = c.get("user")!;
  if (user.role !== "admin") return c.json({ error: "Admins only" }, 403);
  const { mode } = (await c.req.json()) as { mode: PushMode };
  if (mode !== "manual" && mode !== "daily")
    return c.json({ error: "mode is manual or daily" }, 422);
  const d = db(c.env);
  await setState(d, "pushMode", mode);
  await d.insert(t.audit).values({ userId: user.id, action: "push-mode", detail: { mode } });
  return c.json({ mode });
});

/** Pull anything pushed to Underlay from elsewhere. Pushes nothing. */
admin.post("/sync", async (c) => {
  const d = db(c.env);
  const result = await sync(c.env, d);
  forgetState();
  await d.insert(t.audit).values({ userId: c.get("user")!.id, action: "pull", detail: result });
  return c.json(result);
});

const withoutEmail = (detail: unknown) => {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return detail;
  const { email: _, ...rest } = detail as Record<string, unknown>;
  return rest;
};

admin.get("/history", async (c) => {
  const d = db(c.env);
  const isAdmin = c.get("user")!.role === "admin";
  const users = new Map((await d.select().from(t.users)).map((u) => [u.id, u.name]));
  const audit = await d.select().from(t.audit).orderBy(desc(t.audit.id)).limit(200);
  return c.json({
    releases: await d.select().from(t.releases).orderBy(desc(t.releases.id)),
    versions: await d.select().from(t.versions).orderBy(desc(t.versions.seq)),
    audit: audit.map((a) => ({
      ...a,
      // Sign-ins and user changes name an account's email; only admins see the user list.
      detail: isAdmin ? a.detail : withoutEmail(a.detail),
      user: a.userId ? (users.get(a.userId) ?? a.userId) : null,
    })),
  });
});

// ── Users (admins only) ─────────────────────────────────────────────────────────

admin.get("/users", async (c) => {
  if (c.get("user")!.role !== "admin") return c.json({ error: "Admins only" }, 403);
  const d = db(c.env);
  const invited = await lastInvited(d);
  const users = await d.select().from(t.users).orderBy(t.users.email);
  return c.json(users.map((u) => ({ ...u, invitedAt: invited.get(u.email) ?? null })));
});

admin.patch("/users/:id", async (c) => {
  const me = c.get("user")!;
  if (me.role !== "admin") return c.json({ error: "Admins only" }, 403);
  const body = (await c.req.json()) as {
    role?: "admin" | "editor" | "none";
    personId?: string | null;
  };
  const id = c.req.param("id");
  if (body.role !== undefined && !["admin", "editor", "none"].includes(body.role))
    return c.json({ error: "Unknown role" }, 422);
  if (body.personId != null && typeof body.personId !== "string")
    return c.json({ error: "personId: a Person id, or null." }, 422);
  if (id === me.id && body.role && body.role !== "admin")
    return c.json({ error: "You can't remove your own admin role." }, 422);
  const d = db(c.env);
  await d
    .update(t.users)
    .set({
      ...(body.role ? { role: body.role } : {}),
      ...(body.personId !== undefined ? { personId: body.personId } : {}),
    })
    .where(eq(t.users.id, id));
  await d.insert(t.audit).values({
    userId: me.id,
    action: "user-update",
    detail: { id, role: body.role, personId: body.personId },
  });
  return c.json({ ok: true });
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Add someone by email, before they've signed in. The row is matched to their KF account
 * by email the first time they sign in (or sign up) through KF Auth; until then they show
 * as invited.
 */
admin.post("/users", async (c) => {
  const me = c.get("user")!;
  if (me.role !== "admin") return c.json({ error: "Admins only" }, 403);
  const body = (await c.req.json()) as {
    email?: string;
    name?: string;
    role?: "admin" | "editor" | "none";
    personId?: string | null;
    sendInvitation?: boolean;
  };
  const email = body.email?.trim().toLowerCase() ?? "";
  if (!EMAIL.test(email)) return c.json({ error: "That doesn't look like an email address." }, 422);
  const role = body.role ?? "editor";
  if (!["admin", "editor", "none"].includes(role)) return c.json({ error: "Unknown role" }, 422);
  const d = db(c.env);
  if (await d.select().from(t.users).where(eq(t.users.email, email)).get())
    return c.json({ error: `${email} is already a user.` }, 409);
  const id = crypto.randomUUID();
  const name = body.name?.trim() || email;
  await d.insert(t.users).values({ id, email, name, role, personId: body.personId ?? null });
  await d.insert(t.audit).values({ userId: me.id, action: "user-add", detail: { email, role } });
  // Saved either way; if the invitation fails, the admin is told and can send the link.
  const invitation =
    body.sendInvitation && role !== "none"
      ? await sendInvitation(c.env, d, { inviter: me, email, name, role })
      : null;
  return c.json({ id, email, role, invitation }, 201);
});

/** Email an invitation (again) to someone who hasn't signed in yet. */
admin.post("/users/:id/invitation", async (c) => {
  const me = c.get("user")!;
  if (me.role !== "admin") return c.json({ error: "Admins only" }, 403);
  const d = db(c.env);
  const user = await d
    .select()
    .from(t.users)
    .where(eq(t.users.id, c.req.param("id")))
    .get();
  if (!user) return c.json({ error: "Not found" }, 404);
  if (user.sub || user.lastSeenAt)
    return c.json({ error: `${user.email} has already signed in.` }, 409);
  if (user.role === "none") return c.json({ error: "Give them a role first." }, 422);
  const result = await sendInvitation(c.env, d, {
    inviter: me,
    email: user.email,
    name: user.name,
    role: user.role,
  });
  return result.sent ? c.json(result) : c.json({ error: result.error }, 502);
});

/** Remove someone's access entirely. Their past edits keep their name. */
admin.delete("/users/:id", async (c) => {
  const me = c.get("user")!;
  if (me.role !== "admin") return c.json({ error: "Admins only" }, 403);
  const id = c.req.param("id");
  if (id === me.id) return c.json({ error: "You can't remove yourself." }, 422);
  const d = db(c.env);
  const user = await d.select().from(t.users).where(eq(t.users.id, id)).get();
  if (!user) return c.json({ error: "Not found" }, 404);
  // An invitation not yet accepted shouldn't still open the door.
  if (!user.sub && !user.lastSeenAt) await revokeInvitation(c.env, d, me.id, user.email);
  await d.delete(t.users).where(eq(t.users.id, id));
  await d
    .insert(t.audit)
    .values({ userId: me.id, action: "user-remove", detail: { email: user.email } });
  return c.json({ ok: true });
});

/** The preview: a public page rendered with the drafts applied. Served at /admin/preview/*. */
export async function preview(env: Env, path: string) {
  const d = db(env);
  const site = new Site(await draftRecords(d));
  return respond(
    await render(ctxFor(env, site, null), path, async () => [], { indexable: false }),
    { "cache-control": "no-store" },
  );
}

/** Width and height from a PNG, JPEG, GIF or SVG header. */
function dimensions(b: Uint8Array, type: string): { width?: number; height?: number } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (type === "image/png" && b.length > 24)
    return { width: v.getUint32(16), height: v.getUint32(20) };
  if (type === "image/gif" && b.length > 10)
    return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
  if (type === "image/jpeg") {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) break;
      const marker = b[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { height: v.getUint16(i + 5), width: v.getUint16(i + 7) };
      i += 2 + v.getUint16(i + 2);
    }
  }
  if (type === "image/svg+xml") {
    const m = new TextDecoder()
      .decode(b.slice(0, 2000))
      .match(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)"/);
    if (m) return { width: Math.round(Number(m[1])), height: Math.round(Number(m[2])) };
  }
  return {};
}
