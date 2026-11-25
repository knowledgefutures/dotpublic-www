// A page's history, as it is in Underlay: one entry per Underlay version that changed its
// record or one of its sections, newest first, with a word diff of what a reader saw before
// and after. A release is a publish to the site; several can go out in one version, and one
// not pushed yet (`semver` null) isn't history yet. So a change published and undone between
// two pushes never shows here: it never reached Underlay.

import { diffWords } from "diff";
import type { Site } from "./model.ts";

export type Change = {
  release: number;
  createdAt: string;
  note: string | null;
  by: string | null;
  semver: string | null;
  /** When that Underlay version was made, if it's known here. */
  versionAt?: string | null;
  change: "added" | "updated" | "removed";
  hash: string | null;
  data: Record<string, unknown> | null;
};
export type Part = { type: string; id: string; label: string };
export type HistoryPart = Part & {
  change: Change["change"];
  hash: string | null;
  changeNote?: string;
  diff?: { added?: boolean; removed?: boolean; value: string }[];
};
export type HistoryEntry = {
  semver: string;
  /** The version's last release, for ordering. */
  release: number;
  createdAt: string;
  /** Why, from each publish in the version that changed this page. */
  notes: { note: string; by: string | null }[];
  parts: HistoryPart[];
};

const SKIP = new Set([
  "provenance",
  "locale",
  "translationOf",
  "translationStatus",
  "page",
  "sections",
  "order",
  "level",
  "anchor",
]);

/** The text a reader sees in a record: its strings, Markdown rendered and stripped, provenance left out. */
export function readableText(site: Site, data: Record<string, unknown> | null | undefined): string {
  if (!data) return "";
  const out: string[] = [];
  const walk = (v: unknown, key?: string) => {
    if (key && SKIP.has(key)) return;
    if (typeof v === "string")
      out.push(
        site
          .markdown(v)
          .replace(/<[^>]+>/g, "")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;|&#39;/g, (m) => (m === "&quot;" ? '"' : "'"))
          .trim(),
      );
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(data);
  return out.filter(Boolean).join("\n\n");
}

/** Build the history from each part's changes (oldest first, pushed or not). */
export function buildHistory(
  site: Site,
  parts: Part[],
  changesOf: (type: string, id: string) => Change[],
): HistoryEntry[] {
  const entries = new Map<string, HistoryEntry>();
  for (const part of parts) {
    // The part's changes by version; its state after a version is the last of them.
    const byVersion = new Map<string, Change[]>();
    for (const c of changesOf(part.type, part.id))
      if (c.semver) byVersion.set(c.semver, [...(byVersion.get(c.semver) ?? []), c]);
    let prev: Change | null = null;
    for (const [semver, cs] of byVersion) {
      const before: Change | null = prev;
      const after = cs[cs.length - 1]!;
      prev = after;
      if ((before?.hash ?? null) === (after.hash ?? null)) continue;
      const change: Change["change"] = !before?.data
        ? "added"
        : !after.data
          ? "removed"
          : "updated";
      const e: HistoryEntry = entries.get(semver) ?? {
        semver,
        release: after.release,
        createdAt: after.versionAt ?? after.createdAt,
        notes: [],
        parts: [],
      };
      entries.set(semver, e);
      e.release = Math.max(e.release, after.release);
      for (const c of cs)
        if (c.note && !e.notes.some((n) => n.note === c.note && n.by === c.by))
          e.notes.push({ note: c.note, by: c.by });
      const note = (after.data?.provenance as { changeNote?: string } | undefined)?.changeNote;
      e.parts.push({
        ...part,
        change,
        hash: after.hash,
        ...(note && change === "updated" && !cs.some((c) => c.note === note)
          ? { changeNote: note }
          : {}),
        ...(change === "updated"
          ? { diff: diffWords(readableText(site, before!.data), readableText(site, after.data)) }
          : {}),
      });
    }
  }
  return [...entries.values()].sort((a, b) => b.release - a.release);
}
