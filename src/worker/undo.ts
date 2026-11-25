// Undoing a publish, and taking a page off the site.
//
// Either is a new release, never an edit to an old one: the site goes back to how it was,
// and what came off it is kept as a draft. Before a push, the release and its undo cancel
// out, so Underlay never sees either (the push sends what differs from its head). After
// one, the next push carries the reversal: a removal, or the earlier version back.

import { and, desc, eq, gt, lt } from "drizzle-orm";
import * as t from "./db/schema.ts";
import type { Env, User } from "./env.ts";
import { inserts, nextId, setState, transaction, type Db } from "./mirror.ts";
import { asPublisher, PublishError } from "./publish.ts";

/** A record on the site: its data and hash. Null when it isn't on the site. */
export type Shown = { data: Record<string, unknown>; hash: string } | null;

/** One record to put back: what the site shows now, what it should show, and the draft to keep. */
export type Reversal = {
  type: string;
  id: string;
  from: Shown;
  to: Shown;
  /** The content coming off the site, kept as a draft to work on; null keeps none. */
  draft: Record<string, unknown> | null;
};

type DraftNow = { type: string; id: string; data: Record<string, unknown> | null };
export type DraftStep =
  | { op: "rebase"; type: string; id: string; baseHash: string | null }
  | { op: "put"; type: string; id: string; data: Record<string, unknown>; baseHash: string | null }
  | { op: "drop"; type: string; id: string };

/**
 * What happens to the drafts in a reversal. A draft already there with content wins over
 * the content coming off the site, rebased on what the site will show so it isn't a
 * conflict. A deletion draft is dropped: what it deleted is off the site, or back as it was.
 */
export function draftSteps(items: Reversal[], existing: DraftNow[]): DraftStep[] {
  const out: DraftStep[] = [];
  for (const r of items) {
    const dr = existing.find((x) => x.type === r.type && x.id === r.id);
    const baseHash = r.to?.hash ?? null;
    if (dr?.data) out.push({ op: "rebase", type: r.type, id: r.id, baseHash });
    else if (r.draft) out.push({ op: "put", type: r.type, id: r.id, data: r.draft, baseHash });
    else if (dr) out.push({ op: "drop", type: r.type, id: r.id });
  }
  return out;
}

export type UndoResult = { release: number; records: number };

async function reverse(
  env: Env,
  d: Db,
  user: User,
  note: string,
  items: Reversal[],
  action: "undo" | "unpublish",
): Promise<UndoResult> {
  note = note.trim();
  if (!note) throw new PublishError("Say why, for the site's history.");
  if (user.role === "none") throw new PublishError("Only editors can publish.");
  user = await asPublisher(d, user);
  items = items.filter((r) => (r.from?.hash ?? null) !== (r.to?.hash ?? null));
  if (!items.length) throw new PublishError("Nothing to undo: the site already shows that.");

  const existing = (await d.select().from(t.drafts)).filter((dr) =>
    items.some((r) => r.type === dr.type && r.id === dr.id),
  );
  const now = new Date().toISOString();
  const isDraft = (r: { type: string; id: string }) =>
    and(eq(t.drafts.type, r.type), eq(t.drafts.id, r.id));
  const release = await nextId(env, "releases", "id");
  await transaction(d, [
    d.insert(t.releases).values({
      id: release,
      createdAt: now,
      note,
      userId: user.id,
      userName: user.name,
    }),
    ...items.map((r) =>
      r.to
        ? d
            .insert(t.records)
            .values({ type: r.type, id: r.id, data: r.to.data, hash: r.to.hash })
            .onConflictDoUpdate({
              target: [t.records.type, t.records.id],
              set: { data: r.to.data, hash: r.to.hash },
            })
        : d.delete(t.records).where(and(eq(t.records.type, r.type), eq(t.records.id, r.id))),
    ),
    ...inserts(
      d,
      t.changes,
      items.map((r) => ({
        release,
        type: r.type,
        id: r.id,
        change: !r.to ? ("removed" as const) : !r.from ? ("added" as const) : ("updated" as const),
        hash: r.to?.hash ?? null,
        data: r.to?.data ?? null,
      })),
      6,
    ),
    ...draftSteps(items, existing).map((x) =>
      x.op === "rebase"
        ? d.update(t.drafts).set({ baseHash: x.baseHash }).where(isDraft(x))
        : x.op === "drop"
          ? d.delete(t.drafts).where(isDraft(x))
          : d
              .insert(t.drafts)
              .values({
                type: x.type,
                id: x.id,
                data: x.data,
                baseHash: x.baseHash,
                updatedBy: user.id,
                updatedAt: now,
              })
              .onConflictDoUpdate({
                target: [t.drafts.type, t.drafts.id],
                set: { data: x.data, baseHash: x.baseHash, updatedBy: user.id, updatedAt: now },
              }),
    ),
    setState(d, "live", { release }),
    d.insert(t.audit).values({
      userId: user.id,
      action,
      detail: { release, note, records: items.map((r) => `${r.type}/${r.id}`) },
    }),
  ]);
  return { release, records: items.length };
}

async function shown(d: Db, type: string, id: string): Promise<Shown> {
  const r = await d
    .select({ data: t.records.data, hash: t.records.hash })
    .from(t.records)
    .where(and(eq(t.records.type, type), eq(t.records.id, id)))
    .get();
  return r ?? null;
}

/**
 * Whether each of a release's changes can be undone: not when a later release changed the
 * record again (undo that one first).
 */
export async function laterChanges(d: Db, release: number): Promise<Map<string, number>> {
  const rows = await d
    .select({ type: t.changes.type, id: t.changes.id, release: t.changes.release })
    .from(t.changes)
    .where(gt(t.changes.release, release));
  const out = new Map<string, number>();
  for (const r of rows) if (!out.has(`${r.type}/${r.id}`)) out.set(`${r.type}/${r.id}`, r.release);
  return out;
}

/**
 * Undo what a release did to some of its records (`Type/id` keys): each goes back to how it
 * was before, and what the release put on the site becomes a draft again.
 */
export async function undoRelease(
  env: Env,
  d: Db,
  user: User,
  release: number,
  keys: string[],
  note: string,
): Promise<UndoResult> {
  const rows = (await d.select().from(t.changes).where(eq(t.changes.release, release))).filter(
    (c) => keys.includes(`${c.type}/${c.id}`),
  );
  if (!rows.length) throw new PublishError("That publish didn't change those records.");
  const later = await laterChanges(d, release);
  const problems = rows
    .filter((c) => later.has(`${c.type}/${c.id}`))
    .map((c) => `${c.type}/${c.id}: changed again since; undo the later publish first`);
  if (problems.length) throw new PublishError("Some of these can't be undone.", problems);
  const items: Reversal[] = [];
  for (const c of rows) {
    const before = await d
      .select({ data: t.changes.data, hash: t.changes.hash })
      .from(t.changes)
      .where(
        and(eq(t.changes.type, c.type), eq(t.changes.id, c.id), lt(t.changes.release, release)),
      )
      .orderBy(desc(t.changes.release))
      .get();
    items.push({
      type: c.type,
      id: c.id,
      from: await shown(d, c.type, c.id),
      to: before?.data && before.hash ? { data: before.data, hash: before.hash } : null,
      draft: c.change === "removed" ? null : c.data,
    });
  }
  return reverse(env, d, user, note, items, "undo");
}

/**
 * Take a record off the site, a page with its sections, keeping it all as drafts: published
 * again, it's back. Once pushed, its removal goes to Underlay.
 */
export async function unpublish(
  env: Env,
  d: Db,
  user: User,
  type: string,
  id: string,
  note: string,
): Promise<UndoResult> {
  const main = await shown(d, type, id);
  if (!main) throw new PublishError("That isn't on the site.");
  const sections = (await d.select().from(t.records).where(eq(t.records.type, "Section"))).filter(
    (s) => s.data.page === id,
  );
  return reverse(
    env,
    d,
    user,
    note,
    [
      { type, id, from: main, to: null, draft: main.data },
      ...sections.map((s) => ({
        type: "Section",
        id: s.id,
        from: { data: s.data, hash: s.hash },
        to: null,
        draft: s.data,
      })),
    ],
    "unpublish",
  );
}
