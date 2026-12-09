// Documents (pages, standards, news) as the editors see them: one record per language, a
// page with its sections. Loading, translating and creating them.

import { api, editable, type ApiError, type DraftWrite, type Json } from "./api.ts";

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

export { sitePath } from "../shared/paths.ts";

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

/** Whether a record exists, published or as a draft. */
async function exists(type: string, id: string) {
  return api.record(type, id).then(
    () => true,
    (e: ApiError) => (e.status === 404 ? false : Promise.reject(e)),
  );
}

/** A record's content with nothing that ties it to where it came from. */
function detached(d: Json): Json {
  const { translationOf: _of, translationStatus: _status, ...rest } = d;
  return { ...rest, provenance: {} };
}

/** A section id for a page, from its heading, that isn't one of `taken`. */
function sectionId(
  pageKey: string,
  heading: string | undefined,
  locale: string,
  taken: Set<string>,
) {
  const base = `${pageKey}.${slug(heading ?? "") || "section"}`;
  let sid = `${base}@${locale}`;
  for (let n = 2; taken.has(sid); n++) sid = `${base}-${n}@${locale}`;
  taken.add(sid);
  return sid;
}

/**
 * A copy of a document at a new address, as a draft: a page with copies of its sections.
 * The copy is a document of its own, with no history and no translations.
 */
export async function duplicateDoc(
  type: DocType,
  fromId: string,
  p: { title: string; key: string },
) {
  const src = editable(await api.record(type, fromId));
  if (!src) throw new Error("The original has been deleted.");
  const locale: string = src.locale;
  const id = `${p.key}@${locale}`;
  if (await exists(type, id))
    throw new Error(`There's already a ${DOC_LABEL[type]} with the address ${p.key}.`);
  const writes: DraftWrite[] = [];
  const base = detached(src);
  let data: Json;
  if (type === "Page") {
    const taken = new Set<string>();
    const sections: string[] = [];
    for (const [order, sid] of ((src.sections ?? []) as string[]).entries()) {
      const s = editable(await api.record("Section", sid));
      if (!s) continue;
      const nid = sectionId(p.key, s.heading, locale, taken);
      writes.push({ type: "Section", id: nid, data: { ...detached(s), page: id, order } });
      sections.push(nid);
    }
    data = { ...base, route: `/${p.key}/`, title: p.title, sections };
  } else if (type === "Standard") data = { ...base, slug: p.key, name: p.title };
  else data = { ...base, slug: p.key, title: p.title };
  writes.push({ type, id, data });
  await api.saveDrafts(writes);
  return id;
}

/**
 * Replace a page's text with another page's, as drafts: the other page's sections, layout,
 * sidebar, and related links. The page keeps its address, title, description, breadcrumb,
 * translations, and history (its translations marked outdated); a section with the same
 * heading keeps its own history too.
 */
export async function replaceContent(toId: string, fromId: string) {
  const [to, from] = await Promise.all([loadDoc("Page", toId), loadDoc("Page", fromId)]);
  if (!to.main.data) throw new Error("This page has been deleted.");
  if (!from.main.data) throw new Error("That page has been deleted.");
  const page = to.main.data;
  const locale: string = page.locale;
  const current = new Map(to.sections.map((s) => [s.id, s]));
  const taken = new Set<string>();
  const writes: DraftWrite[] = [];
  const sections: string[] = [];
  for (const s of from.sections) {
    if (!s.data) continue;
    const sid = sectionId(keyOf(toId), s.data.heading, locale, taken);
    const was = current.get(sid)?.data;
    // A section that keeps its id keeps its provenance, as any edit does, so one that's the
    // same in both pages is no change at all.
    const data: Json = { ...detached(s.data), locale, page: toId, order: sections.length };
    if (was?.provenance) data.provenance = was.provenance;
    if (was?.translationOf) data.translationOf = was.translationOf;
    writes.push({ type: "Section", id: sid, data });
    sections.push(sid);
  }
  const gone = to.sections.filter((s) => !taken.has(s.id));
  for (const s of gone) if (s.published) writes.push({ type: "Section", id: s.id, data: null });
  const { layout, sidebar, related } = from.main.data;
  const next: Json = { ...page, layout, sections };
  for (const [k, v] of Object.entries({ sidebar, related })) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  writes.push({ type: "Page", id: toId, data: next });
  // The page's translations now translate text it no longer has.
  if (!page.translationOf) {
    const group = (await api.pages()).groups.find(
      (g) => g.type === "Page" && g.items[locale]?.id === toId,
    );
    for (const it of Object.values(group?.items ?? {})) {
      if (it.id === toId || it.status === "outdated") continue;
      const t = editable(await api.record("Page", it.id));
      if (t)
        writes.push({ type: "Page", id: it.id, data: { ...t, translationStatus: "outdated" } });
    }
  }
  await api.saveDrafts(writes);
  for (const s of gone) if (!s.published && s.drafted) await api.discardDraft("Section", s.id);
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
