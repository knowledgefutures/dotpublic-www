// Documents (pages, standards, news) as the editors see them: one record per language, a
// page with its sections. Loading, translating and creating them.

import { api, editable, type DraftWrite, type Json } from "./api.ts";

export type DocType = "Page" | "Standard" | "NewsItem";
export const DOC_TYPES = new Set<string>(["Page", "Standard", "NewsItem"]);
export const DOC_LABEL: Record<DocType, string> = {
  Page: "page",
  Standard: "standard",
  NewsItem: "news item",
};

export const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const relocale = (id: string, locale: string) => id.replace(/@[^@]+$/, `@${locale}`);
/** A document id's key: `home@en` → `home`. */
export const keyOf = (id: string) => id.slice(0, id.lastIndexOf("@"));

export type Loaded = {
  id: string;
  data: Json | null;
  published: boolean;
  drafted: boolean;
};
export type Doc = { main: Loaded; sections: Loaded[] };

const loaded = async (type: string, id: string): Promise<Loaded> => {
  const r = await api.record(type, id);
  return { id, data: editable(r), published: r.published !== null, drafted: r.draft !== null };
};

/** A document, and for a page its sections, each as it would be published. */
export async function loadDoc(type: string, id: string): Promise<Doc> {
  const main = await loaded(type, id);
  const ids: string[] = type === "Page" ? (main.data?.sections ?? []) : [];
  const sections = await Promise.all(
    ids.map((sid) =>
      loaded("Section", sid).catch(() => ({
        id: sid,
        data: null,
        published: false,
        drafted: false,
      })),
    ),
  );
  return { main, sections };
}

/** Where a document shows on the site. */
export function sitePath(type: string, data: Json | null | undefined): string | null {
  if (!data) return null;
  const pre = data.locale === "en" ? "" : `/${data.locale}`;
  if (type === "Page") return `${pre}${data.route}`;
  if (type === "Standard") return `${pre}/standards/${data.slug}/`;
  if (type === "NewsItem") return `${pre}/news/${data.slug}/`;
  return null;
}

/** A copy of a document in another language, its sections with it, each linked to its original. */
export async function createTranslation(type: string, fromId: string, locale: string) {
  const src = editable(await api.record(type, fromId));
  if (!src) throw new Error("The original has been deleted.");
  const id = relocale(fromId, locale);
  const fresh = (d: Json, of: string) => ({
    ...d,
    locale,
    translationOf: d.translationOf ?? of,
    translationStatus: "current",
    provenance: {},
  });
  const writes: DraftWrite[] = [];
  let data: Json = fresh(src, fromId);
  if (type === "Page") {
    const sections: string[] = [];
    for (const sid of (src.sections ?? []) as string[]) {
      const s = editable(await api.record("Section", sid));
      if (!s) continue;
      const nid = relocale(sid, locale);
      writes.push({ type: "Section", id: nid, data: { ...fresh(s, sid), page: id } });
      sections.push(nid);
    }
    data = { ...data, sections };
  }
  writes.push({ type, id, data });
  await api.saveDrafts(writes);
  return id;
}

/** A new, empty document. */
export async function createDoc(
  type: DocType,
  p: { title: string; key: string; locale: string; order?: number },
) {
  const id = `${p.key}@${p.locale}`;
  const base = { locale: p.locale, provenance: {} };
  const data =
    type === "Page"
      ? { ...base, route: `/${p.key}/`, title: p.title, layout: "plain", sections: [] }
      : type === "Standard"
        ? { ...base, slug: p.key, order: p.order ?? 0, name: p.title }
        : {
            ...base,
            slug: p.key,
            category: "news",
            title: p.title,
            date: new Date().toISOString().slice(0, 10),
          };
  await api.saveDrafts([{ type, id, data }]);
  return id;
}

const FIELD_NAMES: Record<string, string> = {
  title: "The title",
  name: "The name",
  summary: "The summary",
  body: "The text",
  route: "The address",
  slug: "The address",
  heading: "The heading",
  category: "The category",
  date: "The date",
  person: "A person",
  organization: "An organisation",
  label: "A link's text",
  href: "A link's address",
};

/**
 * Validation problems in words an editor can act on. The validator reports each failure and
 * every enclosing object and list that fails because of it; only the failures are kept.
 */
export function explain(problems: string[] | undefined): string[] {
  const field = (name: string) =>
    FIELD_NAMES[name] ?? `“${name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}”`;
  const out = (problems ?? []).flatMap((problem) => {
    const [path = "", ...rest] = problem.split(" ");
    const msg = rest.join(" ");
    if (/does not match schema|did not match schema|does not match every subschema/.test(msg))
      return [];
    const required = msg.match(/required property "([^"]+)"/);
    if (required) return [`${field(required[1]!)} is missing.`];
    const last =
      path
        .split("/")
        .filter((s) => s && !/^\d+$/.test(s))
        .pop() ?? "";
    if (/String is too short/.test(msg)) return [`${field(last)} is empty.`];
    if (/format "uri"/.test(msg)) return [`${field(last)} isn't a full web address.`];
    if (/pattern|format/.test(msg)) return [`${field(last)} isn't in the expected form.`];
    if (/additional properties/.test(msg)) return [`${field(last)} has something it can't hold.`];
    return [problem];
  });
  return [...new Set(out)];
}
