// Markdown in the collection's house style. The import wrote every record's Markdown with
// these settings, and the admin's text editor writes edits back with them, so editing one
// sentence doesn't rewrite the rest of the field.

import TurndownService from "turndown";

/**
 * `editor`: the HTML comes from the admin's rich-text editor, which keeps every list item's
 * text in a paragraph of its own. Those items are still a tight list; only an item with
 * several paragraphs is loose.
 */
export function htmlToMarkdown(opts: { editor?: boolean } = {}): (html: string) => string {
  const td = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    emDelimiter: "*",
    strongDelimiter: "**",
    codeBlockStyle: "fenced",
  });
  td.remove(["script", "style"]);
  tables(td);
  if (opts.editor) {
    // A bare address or URL in the text is linked when it's shown (GFM autolinks); the
    // editor marks those links `data-auto`, and one still reading as its address goes back
    // bare.
    td.addRule("autolink", {
      filter: (node) => {
        if (node.nodeName !== "A" || !node.hasAttribute("data-auto")) return false;
        const href = node.getAttribute("href") ?? "";
        const text = node.textContent ?? "";
        return href === `mailto:${text}` || href === text || href === `http://${text}`;
      },
      replacement: (content) => content,
    });
    td.addRule("tightListItem", {
      filter: (node) =>
        node.nodeName === "P" &&
        node.parentNode?.nodeName === "LI" &&
        [...node.parentNode.childNodes].filter((n) => n.nodeName === "P").length === 1,
      replacement: (content, node) => (node.nextSibling ? `${content}\n` : content),
    });
  }
  return (html) => td.turndown(html).trim();
}

const elements = (node: Node | null, names: string[]) =>
  [...(node?.childNodes ?? [])].filter((n) => names.includes(n.nodeName));

/**
 * Tables as GFM pipe tables, which the site renders. The first row is the header, as GFM
 * requires; each cell is one line, so a cell's paragraphs (the editor puts one in each)
 * join with a space.
 */
function tables(td: TurndownService) {
  td.addRule("tableCell", {
    filter: ["th", "td"],
    replacement: (content, node) => {
      const text = content
        .trim()
        .replace(/\s*\n+\s*/g, " ")
        .replace(/\|/g, "\\|");
      const first = elements(node.parentNode, ["TH", "TD"])[0] === node;
      return `${first ? "|" : ""} ${text} |`;
    },
  });
  td.addRule("tableRow", {
    filter: "tr",
    replacement: (content, node) => {
      let table: Node | null = node.parentNode;
      while (table && table.nodeName !== "TABLE") table = table.parentNode;
      const rows = elements(table, ["THEAD", "TBODY", "TFOOT", "TR"]).flatMap((n) =>
        n.nodeName === "TR" ? [n] : elements(n, ["TR"]),
      );
      const header =
        rows[0] === node
          ? `\n|${elements(node, ["TH", "TD"])
              .map(() => " --- |")
              .join("")}`
          : "";
      return `\n${content}${header}`;
    },
  });
  td.addRule("tableSection", {
    filter: ["thead", "tbody", "tfoot"],
    replacement: (content) => content,
  });
  td.addRule("tableColumns", { filter: ["colgroup", "col"], replacement: () => "" });
  td.addRule("table", {
    filter: "table",
    replacement: (content) => `\n\n${content.replace(/^\n+/, "")}\n\n`,
  });
}
