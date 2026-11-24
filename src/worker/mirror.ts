// D1 helpers shared by publish, push and sync: state, batches, and what's waiting for
// Underlay.

import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import * as t from "./db/schema.ts";
import type { Env } from "./env.ts";

export const db = (env: Env) => drizzle(env.DB, { schema: t });
export type Db = ReturnType<typeof db>;

/**
 * For the public site's reads: a D1 session that may read from the nearest replica (read
 * replication), a moment behind the primary at most. The admin, publish, push and sync use
 * `db` (the primary), so an editor reads what they've just written.
 */
export const replica = (env: Env) => env.DB.withSession("first-unconstrained");
/** Drizzle over `replica`. A session has the `prepare` and `batch` drizzle reads with. */
export const readDb = (env: Env): Db =>
  drizzle(replica(env) as unknown as D1Database, { schema: t });

/**
 * SQL for an Asset record's file hash (bare hex), from its `$asset` reference
 * (`ul:asset:<hex>`) or the older `$file` one (`sha256:<hex>`).
 */
export const ASSET_HASH_SQL = `coalesce(substr(json_extract(data, '$.file."$asset"'), 10), substr(json_extract(data, '$.file."$file"'), 8))`;

/** The Underlay head. */
export type Head = { semver: string; hash: string };
/** The latest release on the site. */
export type Live = { release: number };
export type PushMode = "manual" | "daily";

export async function getState<T>(d: Db, key: string): Promise<T | null> {
  const row = await d.select().from(t.state).where(eq(t.state.key, key)).get();
  return (row?.value as T) ?? null;
}
export const setState = (d: Db, key: string, value: unknown) =>
  d
    .insert(t.state)
    .values({ key, value })
    .onConflictDoUpdate({ target: t.state.key, set: { value } });

export const getHead = (d: Db) => getState<Head>(d, "head");
export const getLive = (d: Db) => getState<Live>(d, "live");
export const getPushMode = async (d: Db) => (await getState<PushMode>(d, "pushMode")) ?? "manual";

/** Insert statements in chunks small enough for D1's 100 bound parameters per statement. */
export function inserts<T extends Record<string, unknown>>(
  d: Db,
  table: any,
  rows: T[],
  columns: number,
): any[] {
  const per = Math.max(1, Math.floor(99 / columns));
  const out = [];
  for (let i = 0; i < rows.length; i += per)
    out.push(d.insert(table).values(rows.slice(i, i + per)));
  return out;
}

/** Run statements as one D1 batch, which is one transaction. */
export const transaction = (d: Db, statements: any[]) =>
  statements.length ? d.batch(statements as [any, ...any[]]) : Promise.resolve([]);

export const nextId = async (env: Env, table: "releases" | "versions", column: "id" | "seq") =>
  (
    await env.DB.prepare(`select coalesce(max(${column}), 0) + 1 as n from ${table}`).first<{
      n: number;
    }>()
  )?.n ?? 1;

export type Pending = {
  type: string;
  id: string;
  change: "added" | "updated" | "removed";
  data: Record<string, unknown> | null;
};

/**
 * What's published on the site but not in the Underlay head: records added or changed
 * (`data` set), and records removed (`data` null).
 */
export async function pending(env: Env): Promise<Pending[]> {
  const changed = await env.DB.prepare(
    `select r.type, r.id, r.data, u.hash as pushed from records r left join underlay u on u.type = r.type and u.id = r.id where u.hash is null or u.hash <> r.hash`,
  ).all<{ type: string; id: string; data: string; pushed: string | null }>();
  const removed = await env.DB.prepare(
    `select u.type, u.id from underlay u left join records r on r.type = u.type and r.id = u.id where r.id is null`,
  ).all<{ type: string; id: string }>();
  return [
    ...changed.results.map((r) => ({
      type: r.type,
      id: r.id,
      change: r.pushed ? ("updated" as const) : ("added" as const),
      data: JSON.parse(r.data) as Record<string, unknown>,
    })),
    ...removed.results.map((r) => ({
      type: r.type,
      id: r.id,
      change: "removed" as const,
      data: null,
    })),
  ];
}
