// @vitest-environment happy-dom
// Opening a record's text in the editor and saving it without changes gives back exactly
// the Markdown it started with: an edit to one field never rewrites the rest of it.

import { readFileSync } from "node:fs";
import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { schemas } from "../shared/schema.ts";
import { editorHtmlToMarkdown, extensions, markdownToHtml } from "./rich-text.tsx";

type Json = Record<string, any>;

/** Every Markdown string in a record, found through its type's schema. */
function markdownIn(schema: Json, value: unknown, path: string, out: [string, string][]) {
  if (value === undefined || value === null) return;
  if (schema["x-markdown"] && typeof value === "string") out.push([path, value]);
  else if (schema.type === "array" && Array.isArray(value))
    value.forEach((v, i) => markdownIn(schema.items, v, `${path}/${i}`, out));
  else if (schema.properties && typeof value === "object")
    for (const [k, s] of Object.entries(schema.properties as Json))
      markdownIn(s, (value as Json)[k], `${path}/${k}`, out);
}

const records = readFileSync("import/out/records.ndjson", "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l) as { type: keyof typeof schemas; id: string; data: Json });
const fields: [string, string][] = [];
for (const r of records) markdownIn(schemas[r.type], r.data, `${r.type}/${r.id}`, fields);

/**
 * Fields an edit does rewrite, in ways that look the same on the site. Partners: a loose
 * numbered list (blank lines between items) comes back tight, and its one `**[link](…)**`
 * comes back `[**link**](…)`, the form the other 33 bold links already take.
 */
const KNOWN = new Set(["Section/partners.a-collaborative-effort@en/body"]);

const roundTrip = (md: string) => {
  const editor = new Editor({ extensions: extensions(), content: markdownToHtml(md) });
  const out = editor.isEmpty ? "" : editorHtmlToMarkdown(editor.getHTML());
  editor.destroy();
  return out;
};

describe("rich text", () => {
  it("finds the collection's Markdown", () => expect(fields.length).toBeGreaterThan(300));

  it("round-trips every Markdown field unchanged", () => {
    // Lines of only spaces show as nothing on the site, and the editor drops them.
    const norm = (md: string) => md.replace(/\n[ \t]+\n/g, "\n\n").replace(/\n{3,}/g, "\n\n");
    const changed = fields.flatMap(([path, md]) => {
      const out = roundTrip(md);
      if (out === norm(md) || KNOWN.has(path)) return [];
      let i = 0;
      while (md[i] === out[i]) i++;
      return [{ path, was: md.slice(i - 30, i + 40), now: out.slice(i - 30, i + 40) }];
    });
    expect(changed.slice(0, 5)).toEqual([]);
  });

  it("writes edits in the house style", () => {
    const editor = new Editor({ extensions: extensions(), content: "" });
    editor.commands.setContent(
      "<p>One <strong>two</strong> <em>three</em> <a href='/x/'>four</a></p><ul><li><p>a</p></li><li><p>b</p></li></ul>",
    );
    expect(editorHtmlToMarkdown(editor.getHTML())).toBe(
      "One **two** *three* [four](/x/)\n\n-   a\n-   b",
    );
  });

  it("keeps tables as GFM tables", () => {
    const md = "| When you… | We collect |\n| --- | --- |\n| Email us | Your email/name |";
    expect(roundTrip(md)).toBe(md);
    const privacy = fields.find(
      ([p]) => p === "Section/privacy-policy.what-we-collect-and-why@en/body",
    );
    expect(privacy?.[1]).toMatch(
      /^\| When you… \| We collect \| Lawful basis \|\n\| --- \| --- \| --- \|\n\| Email us \|/,
    );
  });
});
