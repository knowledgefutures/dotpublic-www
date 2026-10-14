// A page's history, from its records' histories: the page record and, for a Page, each
// of its sections. Grouped by collection version, newest first, with a word diff of what
// changed where the earlier text is known.

import { diffWords } from "diff";
import { get, historyOf, sectionsOf } from "./site.ts";
import type { HistoryEntry, Page } from "./types.ts";

export type HistoryPart = {
  type: string;
  id: string;
  label: string;
  change: HistoryEntry["change"];
  hash: string | null;
  changeNote?: string;
  diff?: { added: boolean; removed: boolean; value: string }[];
};
export type HistoryVersion = {
  semver: string;
  createdAt: string;
  message: string | null;
  parts: HistoryPart[];
};

/** The text a reader sees in a record, for diffing: every string but the provenance. */
export function readableText(data: Record<string, unknown> | undefined): string {
  if (!data) return "";
  const out: string[] = [];
  const walk = (v: unknown, key?: string) => {
    if (
      key === "provenance" ||
      key === "locale" ||
      key === "translationOf" ||
      key === "translationStatus" ||
      key === "page" ||
      key === "sections"
    )
      return;
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(data);
  return out.join("\n\n");
}

export function historyFor(type: string, id: string): HistoryVersion[] {
  const parts: {
    type: string;
    id: string;
    label: string;
    current: Record<string, unknown> | undefined;
  }[] = [
    { type, id, label: id, current: get(type as "Page", id) as unknown as Record<string, unknown> },
  ];
  if (type === "Page") {
    const page = get("Page", id) as Page | undefined;
    if (page)
      for (const { id: sid, section } of sectionsOf(page))
        parts.push({
          type: "Section",
          id: sid,
          label: section.heading ?? sid,
          current: section as unknown as Record<string, unknown>,
        });
  }
  const versions = new Map<string, HistoryVersion>();
  for (const part of parts) {
    const entries = historyOf(part.type, part.id);
    entries.forEach((e, i) => {
      const after = entries[i + 1]?.before ?? (i === entries.length - 1 ? part.current : undefined);
      const v = versions.get(e.semver) ?? {
        semver: e.semver,
        createdAt: e.createdAt,
        message: e.message,
        parts: [],
      };
      versions.set(e.semver, v);
      const note = (after?.provenance as { changeNote?: string } | undefined)?.changeNote;
      v.parts.push({
        type: part.type,
        id: part.id,
        label: part.label,
        change: e.change,
        hash: e.hash,
        ...(note && e.change !== "added" ? { changeNote: note } : {}),
        ...(e.change === "updated" && e.before && after
          ? { diff: diffWords(readableText(e.before), readableText(after)) }
          : {}),
      });
    });
  }
  return [...versions.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
