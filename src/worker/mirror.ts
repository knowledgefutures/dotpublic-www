// The published mirror in D1: reading the head, and writing a version into it. Only sync
// and publish write here.

import { drizzle } from "drizzle-orm/d1";
import { and, eq, sql } from "drizzle-orm";
import { recordHash } from "../shared/canonical.ts";
import * as t from "./db/schema.ts";
import type { Env } from "./env.ts";
import type { RawRecord } from "./underlay.ts";

export const db = (env: Env) => drizzle(env.DB, { schema: t });
export type Db = ReturnType<typeof db>;

export type Head = { semver: string; hash: string };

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

/** Replace the mirror's records with a version's, hashing each, in one transaction. */
export async function replaceRecords(d: Db, records: RawRecord[]) {
  const rows = await Promise.all(
    records.map(async (r) => ({
      type: r.type,
      id: r.id,
      data: r.data,
      hash: await recordHash(r.type, r.id, r.data),
    })),
  );
  await transaction(d, [d.delete(t.records), ...inserts(d, t.records, rows, 4)]);
}

export const replaceSchemas = (d: Db, schemas: Record<string, Record<string, unknown>>) =>
  transaction(d, [
    d.delete(t.schemas),
    ...inserts(
      d,
      t.schemas,
      Object.entries(schemas).map(([type, schema]) => ({ type, schema })),
      2,
    ),
  ]);

/** Record a version and the changes in it. */
export async function recordVersion(
  d: Db,
  v: { semver: string; hash: string; createdAt: string; message: string | null },
  changes: {
    type: string;
    id: string;
    change: "added" | "updated" | "removed";
    data: Record<string, unknown> | null;
  }[],
) {
  const seq =
    ((
      await d
        .select({ n: sql<number>`coalesce(max(${t.versions.seq}), 0)` })
        .from(t.versions)
        .get()
    )?.n ?? 0) + 1;
  const rows = await Promise.all(
    changes.map(async (c) => ({
      semver: v.semver,
      ...c,
      hash: c.data ? await recordHash(c.type, c.id, c.data) : null,
    })),
  );
  await transaction(d, [
    d
      .insert(t.versions)
      .values({ ...v, seq })
      .onConflictDoNothing(),
    d.delete(t.changes).where(eq(t.changes.semver, v.semver)),
    ...inserts(d, t.changes, rows, 6),
  ]);
}

export const publishedRecord = (d: Db, type: string, id: string) =>
  d
    .select()
    .from(t.records)
    .where(and(eq(t.records.type, type), eq(t.records.id, id)))
    .get();
