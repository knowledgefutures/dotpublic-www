// Publishing: drafts become a new version on Underlay, then the mirror. The push is the
// publish, so readers only ever see what exists on Underlay (architecture.md).

import { Validator } from "@cfworker/json-schema";
import { and, eq } from "drizzle-orm";
import { jcs, recordHash } from "../shared/canonical.ts";
import { schemas as codeSchemas } from "../shared/schema.ts";
import * as t from "./db/schema.ts";
import type { Env, User } from "./env.ts";
import { getHead, inserts, setState, transaction, type Db } from "./mirror.ts";
import { sync } from "./sync.ts";
import { underlay, type CommitResult, type RawRecord } from "./underlay.ts";

export class PublishError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

const isDocument = (type: string) =>
  "provenance" in ((codeSchemas as Record<string, any>)[type]?.properties ?? {});

/** What a draft becomes when it's published: a document gets its provenance stamped. */
export function stamp(
  type: string,
  data: Record<string, unknown>,
  user: User,
  note: string,
  today: string,
) {
  if (!isDocument(type)) return data;
  const prev = (data.provenance ?? {}) as Record<string, unknown>;
  const provenance: Record<string, unknown> = {
    ...prev,
    editedByName: user.name,
    updated: today,
    changeNote: note,
  };
  if (user.personId) provenance.editedBy = user.personId;
  else delete provenance.editedBy;
  return { ...data, provenance };
}

/** Draft problems that stop a publish: records that changed on Underlay since the draft began. */
export async function conflicts(d: Db): Promise<string[]> {
  const rows = await d
    .select({
      type: t.drafts.type,
      id: t.drafts.id,
      base: t.drafts.baseHash,
      current: t.records.hash,
    })
    .from(t.drafts)
    .leftJoin(t.records, and(eq(t.records.type, t.drafts.type), eq(t.records.id, t.drafts.id)));
  return rows.filter((r) => (r.current ?? null) !== r.base).map((r) => `${r.type}/${r.id}`);
}

export async function publish(env: Env, d: Db, user: User, note: string): Promise<CommitResult> {
  note = note.trim();
  if (!note) throw new PublishError("A publish needs a note saying why things changed.");
  if (user.role === "none") throw new PublishError("Only editors can publish.");

  // Publish against the real head: pull anything pushed from elsewhere first.
  await sync(env, d);
  const head = await getHead(d);
  if (!head) throw new PublishError("The mirror is empty; sync first.");

  const drafts = await d.select().from(t.drafts);
  if (!drafts.length) throw new PublishError("Nothing to publish.");
  const stale = await conflicts(d);
  if (stale.length)
    throw new PublishError(
      "These records changed on Underlay since they were edited here. Review them first.",
      stale,
    );

  const today = new Date().toISOString().slice(0, 10);
  const records: RawRecord[] = [];
  const deletes: { type: string; id: string }[] = [];
  const problems: string[] = [];
  const validators = new Map<string, Validator>();
  for (const dr of drafts) {
    if (dr.data === null) {
      deletes.push({ type: dr.type, id: dr.id });
      continue;
    }
    const schema = (codeSchemas as Record<string, object>)[dr.type];
    if (!schema) {
      problems.push(`${dr.type}/${dr.id}: no such type`);
      continue;
    }
    const data = stamp(dr.type, dr.data, user, note, today);
    const v = validators.get(dr.type) ?? new Validator(schema as never, "7", false);
    validators.set(dr.type, v);
    const res = v.validate(data);
    if (!res.valid)
      problems.push(
        `${dr.type}/${dr.id}: ${res.errors.map((e) => `${e.instanceLocation} ${e.error}`).join("; ")}`,
      );
    records.push({ type: dr.type, id: dr.id, data });
  }
  if (problems.length) throw new PublishError("Some drafts don't fit the content model.", problems);

  // The type set goes with the push only when the code's differs from the head's.
  const headSchemas = Object.fromEntries(
    (await d.select().from(t.schemas)).map((s) => [s.type, s.schema]),
  );
  const schemasChanged = jcs(headSchemas) !== jcs(codeSchemas);

  const result = await underlay(env).push({
    base: head.semver,
    message: note,
    actor: user.email,
    schemas: schemasChanged ? (codeSchemas as Record<string, unknown>) : undefined,
    records,
    deletes,
    file: async (hash) => (await env.FILES.get(`files/${hash}`))?.arrayBuffer() ?? null,
  });

  // Mirror the new version, in one transaction.
  const now = new Date().toISOString();
  const hashed = await Promise.all(
    records.map(async (r) => ({ ...r, hash: await recordHash(r.type, r.id, r.data) })),
  );
  const seq =
    (await d.select({ seq: t.versions.seq }).from(t.versions)).reduce(
      (m, v) => Math.max(m, v.seq),
      0,
    ) + 1;
  const statements: any[] = [
    ...hashed.map((r) =>
      d
        .insert(t.records)
        .values(r)
        .onConflictDoUpdate({
          target: [t.records.type, t.records.id],
          set: { data: r.data, hash: r.hash },
        }),
    ),
    ...deletes.map((x) =>
      d.delete(t.records).where(and(eq(t.records.type, x.type), eq(t.records.id, x.id))),
    ),
    d
      .insert(t.versions)
      .values({ semver: result.semver, hash: result.hash, seq, createdAt: now, message: note }),
    ...inserts(
      d,
      t.changes,
      [
        ...hashed.map((r) => ({
          semver: result.semver,
          type: r.type,
          id: r.id,
          change: drafts.find((x) => x.type === r.type && x.id === r.id)?.baseHash
            ? ("updated" as const)
            : ("added" as const),
          hash: r.hash,
          data: r.data,
        })),
        ...deletes.map((x) => ({
          semver: result.semver,
          type: x.type,
          id: x.id,
          change: "removed" as const,
          hash: null,
          data: null,
        })),
      ],
      6,
    ),
    d.delete(t.drafts),
    setState(d, "head", { semver: result.semver, hash: result.hash }),
    d
      .insert(t.audit)
      .values({
        userId: user.id,
        action: "publish",
        detail: {
          semver: result.semver,
          note,
          records: records.length,
          deletes: deletes.length,
          schemasChanged,
        },
      }),
  ];
  if (schemasChanged)
    statements.push(
      d.delete(t.schemas),
      ...inserts(
        d,
        t.schemas,
        Object.entries(codeSchemas).map(([type, schema]) => ({ type, schema })),
        2,
      ),
    );
  await transaction(d, statements);
  return result;
}
