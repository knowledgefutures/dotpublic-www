// A page's history: every version in which its record, or one of its sections, was added,
// changed or removed, newest first, with a word diff of what a reader saw before and after.

import { diffWords } from "diff";
import type { Site } from "./model.ts";

export type Change = {
  semver: string;
  seq: number;
  createdAt: string;
  message: string | null;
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
export type HistoryVersion = {
  semver: string;
  createdAt: string;
  message: string | null;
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
): HistoryVersion[] {
  const versions = new Map<string, HistoryVersion & { seq: number }>();
  for (const part of parts) {
    const list = changesOf(part.type, part.id);
    list.forEach((c, i) => {
      const v = versions.get(c.semver) ?? {
        semver: c.semver,
        seq: c.seq,
        createdAt: c.createdAt,
        message: c.message,
        parts: [],
      };
      versions.set(c.semver, v);
      const before = i > 0 ? list[i - 1]!.data : null;
      const note = (c.data?.provenance as { changeNote?: string } | undefined)?.changeNote;
      v.parts.push({
        ...part,
        change: c.change,
        hash: c.hash,
        ...(note && c.change === "updated" ? { changeNote: note } : {}),
        ...(c.change === "updated" && before
          ? { diff: diffWords(readableText(site, before), readableText(site, c.data)) }
          : {}),
      });
    });
  }
  return [...versions.values()]
    .sort((a, b) => b.seq - a.seq)
    .map((v) => ({ semver: v.semver, createdAt: v.createdAt, message: v.message, parts: v.parts }));
}
