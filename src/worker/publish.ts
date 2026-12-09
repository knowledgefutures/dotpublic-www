// Publishing and pushing, two steps (architecture.md):
//   publish  drafts → the site, at once, as a release with a note. No network.
//   push     everything published since the last push → one new Underlay version.
// Pushing is manual by default; an admin can make the nightly job push instead.

import { Validator } from "@cfworker/json-schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { assetHash } from "../shared/asset-ref.ts";
import { jcs, recordHash } from "../shared/canonical.ts";
import { sitePath } from "../shared/paths.ts";
import { schemas as codeSchemas } from "../shared/schema.ts";
import * as t from "./db/schema.ts";
import type { Env, User } from "./env.ts";
import { getHead, inserts, nextId, pending, setState, transaction, type Db } from "./mirror.ts";
import { sync } from "./sync.ts";
import { underlay, type CommitResult } from "./underlay.ts";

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

/**
 * The name a publish puts on pages and in the version note: the Person they publish as, or
 * their account's name. Never an email address: accounts made by an emailed code can have no
 * name, and the account's name then falls back to the address, which isn't for publishing.
 */
export function publisherName(accountName: string, personName?: string | null): string | null {
  const name = (personName ?? "").trim() || accountName.trim();
  return name && !name.includes("@") ? name : null;
}

/** Drafts whose published record changed since the draft began (a pull from Underlay). */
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

/** The user, named as they publish (see publisherName); throws when they have no name to publish under. */
export async function asPublisher(d: Db, user: User): Promise<User> {
  const person = user.personId
    ? await d
        .select({ data: t.records.data })
        .from(t.records)
        .where(and(eq(t.records.type, "Person"), eq(t.records.id, user.personId)))
        .get()
    : undefined;
  const name = publisherName(user.name, person?.data.name as string | undefined);
  if (!name)
    throw new PublishError(
      "Pages name who published them, and your account has only an email address. In Users, an admin chooses who you publish as; then publish.",
    );
  return { ...user, name };
}

type Rec = { type: string; id: string; data: Record<string, unknown> };

/**
 * Addresses that two documents would share once `changed` are published (and `removed`
 * deleted). Only clashes involving a changed document count, so an earlier one never
 * blocks an unrelated publish.
 */
export function addressClashes(
  published: Rec[],
  changed: Rec[],
  removed: { type: string; id: string }[],
): string[] {
  const key = (r: { type: string; id: string }) => `${r.type}/${r.id}`;
  const after = new Map(published.map((r) => [key(r), r]));
  for (const r of removed) after.delete(key(r));
  for (const r of changed) after.set(key(r), r);
  const byPath = new Map<string, string[]>();
  for (const r of after.values()) {
    const path = sitePath(r.type, r.data);
    if (path) byPath.set(path, [...(byPath.get(path) ?? []), key(r)]);
  }
  const touched = new Set(changed.map(key));
  return [...byPath]
    .filter(([, keys]) => keys.length > 1 && keys.some((k) => touched.has(k)))
    .map(([path, keys]) => `${path} would belong to more than one page: ${keys.join(", ")}`);
}

export type PublishResult = { release: number; records: number; deletes: number };

/**
 * Put the drafts on the site, now: every draft, or with `only` (`Type/id` keys) just those,
 * leaving the rest as drafts.
 */
export async function publish(
  env: Env,
  d: Db,
  user: User,
  note: string,
  only?: string[],
): Promise<PublishResult> {
  note = note.trim();
  if (!note) throw new PublishError("A publish needs a note saying why things changed.");
  if (user.role === "none") throw new PublishError("Only editors can publish.");
  const chosen = (key: string) => !only || only.includes(key);
  const drafts = (await d.select().from(t.drafts)).filter((dr) => chosen(`${dr.type}/${dr.id}`));
  if (!drafts.length) throw new PublishError("Nothing to publish.");
  const stale = (await conflicts(d)).filter(chosen);
  if (stale.length)
    throw new PublishError(
      "These records changed since they were edited here. Review them first.",
      stale,
    );

  user = await asPublisher(d, user);

  const today = new Date().toISOString().slice(0, 10);
  const problems: string[] = [];
  const validators = new Map<string, Validator>();
  const upserts: {
    type: string;
    id: string;
    data: Record<string, unknown>;
    hash: string;
    added: boolean;
  }[] = [];
  const deletes: { type: string; id: string }[] = [];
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
    upserts.push({
      type: dr.type,
      id: dr.id,
      data,
      hash: await recordHash(dr.type, dr.id, data),
      added: !dr.baseHash,
    });
  }
  if (problems.length) throw new PublishError("Some drafts don't fit the content model.", problems);
  const docs = await d
    .select({ type: t.records.type, id: t.records.id, data: t.records.data })
    .from(t.records)
    .where(inArray(t.records.type, ["Page", "Standard", "NewsItem"]));
  const clashes = addressClashes(docs as Rec[], upserts, deletes);
  if (clashes.length)
    throw new PublishError(
      "Two pages can't share an address. Change one of them in its Settings, or publish the other's removal at the same time.",
      clashes,
    );

  const release = await nextId(env, "releases", "id");
  await transaction(d, [
    d.insert(t.releases).values({
      id: release,
      createdAt: new Date().toISOString(),
      note,
      userId: user.id,
      userName: user.name,
    }),
    ...upserts.map((r) =>
      d
        .insert(t.records)
        .values({ type: r.type, id: r.id, data: r.data, hash: r.hash })
        .onConflictDoUpdate({
          target: [t.records.type, t.records.id],
          set: { data: r.data, hash: r.hash },
        }),
    ),
    ...deletes.map((x) =>
      d.delete(t.records).where(and(eq(t.records.type, x.type), eq(t.records.id, x.id))),
    ),
    ...inserts(
      d,
      t.changes,
      [
        ...upserts.map((r) => ({
          release,
          type: r.type,
          id: r.id,
          change: r.added ? ("added" as const) : ("updated" as const),
          hash: r.hash,
          data: r.data,
        })),
        ...deletes.map((x) => ({
          release,
          type: x.type,
          id: x.id,
          change: "removed" as const,
          hash: null,
          data: null,
        })),
      ],
      6,
    ),
    ...(only
      ? drafts.map((dr) =>
          d.delete(t.drafts).where(and(eq(t.drafts.type, dr.type), eq(t.drafts.id, dr.id))),
        )
      : [d.delete(t.drafts)]),
    setState(d, "live", { release }),
    d.insert(t.audit).values({
      userId: user.id,
      action: "publish",
      detail: { release, note, records: upserts.length, deletes: deletes.length },
    }),
  ]);
  return { release, records: upserts.length, deletes: deletes.length };
}

/** Send everything published since the last push to Underlay, as one version. Null when there's nothing to send. */
export async function push(
  env: Env,
  d: Db,
  actor: { id: string | null; email: string; name: string },
  note?: string,
): Promise<CommitResult | null> {
  // Push against the real head: pull anything pushed from elsewhere first.
  await sync(env, d);
  const head = await getHead(d);
  if (!head) throw new PublishError("Underlay hasn't been read yet; check Underlay first.");

  const waiting = await pending(env);
  const unpushed = await d
    .select()
    .from(t.releases)
    .where(isNull(t.releases.semver))
    .orderBy(t.releases.id);
  const headSchemas = Object.fromEntries(
    (await d.select().from(t.schemas)).map((s) => [s.type, s.schema]),
  );
  const schemasChanged = jcs(headSchemas) !== jcs(codeSchemas);
  if (!waiting.length && !schemasChanged) return null;

  const message =
    note?.trim() ||
    (unpushed.length
      ? unpushed
          .map(
            (r) =>
              `${r.createdAt.slice(0, 10)}${r.userName ? ` (${r.userName})` : ""}: ${r.note ?? ""}`,
          )
          .join("\n")
      : "Content model update");

  // A file's media type, from the Asset that holds it.
  const mediaTypes = new Map<string, string>();
  for (const p of waiting) {
    const hash = p.type === "Asset" ? assetHash(p.data?.file) : null;
    if (hash && typeof p.data?.mediaType === "string") mediaTypes.set(hash, p.data.mediaType);
  }

  const result = await underlay(env).push({
    base: head.semver,
    message,
    actor: actor.email,
    schemas: schemasChanged ? (codeSchemas as Record<string, unknown>) : undefined,
    records: waiting.filter((p) => p.data).map((p) => ({ type: p.type, id: p.id, data: p.data! })),
    deletes: waiting.filter((p) => !p.data).map((p) => ({ type: p.type, id: p.id })),
    file: async (hash) => {
      const obj = await env.FILES.get(`files/${hash}`);
      if (!obj) return null;
      return {
        bytes: await obj.arrayBuffer(),
        type: mediaTypes.get(hash) ?? obj.httpMetadata?.contentType,
      };
    },
  });

  const upserts = await Promise.all(
    waiting
      .filter((p) => p.data)
      .map(async (p) => ({ type: p.type, id: p.id, hash: await recordHash(p.type, p.id, p.data) })),
  );
  const seq = await nextId(env, "versions", "seq");
  const statements: any[] = [
    ...upserts.map((r) =>
      d
        .insert(t.underlay)
        .values(r)
        .onConflictDoUpdate({ target: [t.underlay.type, t.underlay.id], set: { hash: r.hash } }),
    ),
    ...waiting
      .filter((p) => !p.data)
      .map((p) =>
        d.delete(t.underlay).where(and(eq(t.underlay.type, p.type), eq(t.underlay.id, p.id))),
      ),
    d.insert(t.versions).values({
      semver: result.semver,
      hash: result.hash,
      seq,
      createdAt: new Date().toISOString(),
      message,
    }),
    d.update(t.releases).set({ semver: result.semver }).where(isNull(t.releases.semver)),
    setState(d, "head", { semver: result.semver, hash: result.hash }),
    setState(d, "lastPush", {
      at: new Date().toISOString(),
      semver: result.semver,
      by: actor.name,
    }),
    setState(d, "conflicts", []),
    d.insert(t.audit).values({
      userId: actor.id,
      action: "push",
      detail: {
        semver: result.semver,
        records: upserts.length,
        deletes: waiting.length - upserts.length,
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
