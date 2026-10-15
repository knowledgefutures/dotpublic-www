// A page's history: every release in which its record, or one of its sections, was added,
// changed or removed, newest first, with a word diff of what a reader saw before and after.
// A release is a publish to the site; `semver` is the Underlay version it went out in, null
// until it's pushed.

import { diffWords } from "diff";
import type { Site } from "./model.ts";

export type Change = {
  release: number;
  createdAt: string;
  note: string | null;
  by: string | null;
  semver: string | null;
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
  release: number;
  createdAt: string;
  note: string | null;
  by: string | null;
  semver: string | null;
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

/** Build the history from each part's changes (oldest first). */
export function buildHistory(
  site: Site,
  parts: Part[],
  changesOf: (type: string, id: string) => Change[],
): HistoryEntry[] {
  const entries = new Map<number, HistoryEntry>();
  for (const part of parts) {
    const list = changesOf(part.type, part.id);
    list.forEach((c, i) => {
      const e = entries.get(c.release) ?? {
        release: c.release,
        createdAt: c.createdAt,
        note: c.note,
        by: c.by,
        semver: c.semver,
        parts: [],
      };
      entries.set(c.release, e);
      const before = i > 0 ? list[i - 1]!.data : null;
      const note = (c.data?.provenance as { changeNote?: string } | undefined)?.changeNote;
      e.parts.push({
        ...part,
        change: c.change,
        hash: c.hash,
        ...(note && c.change === "updated" && note !== c.note ? { changeNote: note } : {}),
        ...(c.change === "updated" && before
          ? { diff: diffWords(readableText(site, before), readableText(site, c.data)) }
          : {}),
      });
    });
  }
  return [...entries.values()].sort((a, b) => b.release - a.release);
}
