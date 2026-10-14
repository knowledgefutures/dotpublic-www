import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, editable, type Json } from "../api.ts";
import { ObjectField, type Languages } from "../form.tsx";
import { btn, btnDanger, btnPrimary, DraftBadge, H1, Problems, when } from "../ui.tsx";

const DOCUMENTS = new Set(["Page", "Section", "Standard", "NewsItem", "SiteSettings"]);
/** Fields about the record rather than its content, shown below it. */
const META = ["translationOf", "translationStatus", "provenance"];
const metaSchema = (s: Json) => ({
  ...s,
  required: (s.required ?? []).filter((k: string) => META.includes(k)),
  properties: Object.fromEntries(
    META.filter((k) => s.properties?.[k]).map((k) => [k, s.properties[k]]),
  ),
});
const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const relocale = (id: string, locale: string) => id.replace(/@[^@]+$/, `@${locale}`);

function useLanguages(): Languages {
  return (
    useQuery({ queryKey: ["pages"], queryFn: api.pages }).data?.languages ?? [
      { locale: "en", label: "English" },
    ]
  );
}

/** Where a record shows on the site, for the preview. */
function previewPath(
  type: string,
  data: Json | null | undefined,
  page?: Json | null,
): string | null {
  if (!data) return null;
  const pre = (l: string) => (l === "en" ? "" : `/${l}`);
  if (type === "Page") return `${pre(data.locale)}${data.route}`;
  if (type === "Standard") return `${pre(data.locale)}/standards/${data.slug}/`;
  if (type === "NewsItem") return `${pre(data.locale)}/news/${data.slug}/`;
  if (type === "Section" && page) return `${pre(page.locale)}${page.route}`;
  return null;
}

export function RecordEditor() {
  const { type = "", id = "" } = useParams();
  const [search] = useSearchParams();
  const isNew = id === "new";
  const nav = useNavigate();
  const qc = useQueryClient();
  const languages = useLanguages();
  const schemas = useQuery({ queryKey: ["schemas"], queryFn: api.schemas });
  const record = useQuery({
    queryKey: ["record", type, id],
    queryFn: () => api.record(type, id),
    enabled: !isNew,
  });
  const from = search.get("from");
  const source = useQuery({
    queryKey: ["record", type, from],
    queryFn: () => api.record(type, from!),
    enabled: isNew && !!from,
  });

  const [value, setValue] = useState<Json | null>(null);
  const [newKey, setNewKey] = useState("");
  const [locale, setLocale] = useState(search.get("locale") ?? "en");
  const [problems, setProblems] = useState<string[]>([]);
  const [previewKey, setPreviewKey] = useState(0);

  // Start from the draft or published record; a new one from a translation source or blank.
  useEffect(() => {
    setProblems([]);
    if (!isNew) return setValue(record.data ? editable(record.data) : null);
    if (from) {
      const src = source.data && editable(source.data);
      if (!src) return;
      setNewKey("");
      return setValue({
        ...src,
        locale,
        translationOf: src.translationOf ?? from,
        translationStatus: "current",
        provenance: {},
      });
    }
    setValue(
      DOCUMENTS.has(type)
        ? { locale, provenance: {}, ...(type === "Page" ? { sections: [], layout: "plain" } : {}) }
        : {},
    );
  }, [type, id, isNew, from, record.data, source.data]);

  const schema = schemas.data?.[type];
  const isDoc = DOCUMENTS.has(type);
  const recordId = isNew
    ? from
      ? relocale(from, locale)
      : isDoc
        ? `${slug(newKey)}@${locale}`
        : slug(newKey)
    : id;
  const sectionPage = useQuery({
    queryKey: ["record", "Page", value?.page],
    queryFn: () => api.record("Page", value!.page),
    enabled: type === "Section" && !!value?.page,
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!value) return;
      let data = isDoc ? { ...value, locale } : value;
      // A translated page brings its sections along, each as a linked copy.
      if (isNew && from && type === "Page" && Array.isArray(value.sections)) {
        const ids: string[] = [];
        for (const sid of value.sections as string[]) {
          const s = await api.record("Section", sid);
          const src = editable(s);
          if (!src) continue;
          const nid = relocale(sid, locale);
          await api.saveDraft("Section", nid, {
            ...src,
            locale,
            page: recordId,
            translationOf: src.translationOf ?? sid,
            translationStatus: "current",
            provenance: {},
          });
          ids.push(nid);
        }
        data = { ...data, sections: ids };
      }
      return api.saveDraft(type, recordId, data);
    },
    onSuccess: (r) => {
      setProblems(r?.problems ?? []);
      qc.invalidateQueries();
      setPreviewKey((k) => k + 1);
      if (isNew) nav(`/records/${type}/${encodeURIComponent(recordId)}`, { replace: true });
    },
  });
  const discard = useMutation({
    mutationFn: () => api.discardDraft(type, id),
    onSuccess: () => qc.invalidateQueries(),
  });
  const remove = useMutation({
    mutationFn: () => api.saveDraft(type, id, null),
    onSuccess: () => qc.invalidateQueries(),
  });

  if (!schema || (!isNew && record.isLoading))
    return <p className="text-sm text-slate-500">Loading…</p>;
  if (!isNew && record.error) return <p className="text-sm text-red-700">{record.error.message}</p>;

  const draft = record.data?.draft;
  const deleted = draft && draft.data === null;
  const status = isNew
    ? "new"
    : deleted
      ? "delete"
      : draft
        ? record.data?.published
          ? "change"
          : "new"
        : null;
  const preview = previewPath(type, value, sectionPage.data && editable(sectionPage.data));
  const hide = ["sections", ...(type === "Section" ? ["page"] : []), ...(isDoc ? ["locale"] : [])];

  return (
    <div className={preview ? "grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""}>
      <div className="min-w-0">
        <H1
          aside={
            <>
              <DraftBadge kind={status} />
              {!isNew && draft && (
                <button className={btn} onClick={() => discard.mutate()}>
                  Discard draft
                </button>
              )}
              {!isNew && !deleted && record.data?.published && (
                <button
                  className={btnDanger}
                  onClick={() =>
                    confirm("Remove this record when the next publish happens?") && remove.mutate()
                  }
                >
                  Delete
                </button>
              )}
              <button
                className={btnPrimary}
                disabled={!value || save.isPending || (isNew && !from && !newKey) || !!deleted}
                onClick={() => save.mutate()}
              >
                {save.isPending ? "Saving…" : "Save draft"}
              </button>
            </>
          }
        >
          <Link
            className="text-slate-400 hover:text-slate-700"
            to={
              type === "Page" || type === "Standard" || type === "NewsItem"
                ? "/pages"
                : `/records/${type}`
            }
          >
            {type}
          </Link>{" "}
          / {isNew ? "New" : (value?.title ?? value?.name ?? value?.heading ?? id)}
        </H1>
        <p className="mb-3 text-xs text-slate-500">
          {isNew ? (
            <>Saved as a draft; it's published with the next publish.</>
          ) : (
            <>
              <code>{id}</code> · {draft ? `draft saved ${when(draft.updatedAt)}` : "published"}
              {record.data?.hash && (
                <>
                  {" "}
                  · published hash <code>{record.data.hash.slice(0, 12)}</code>
                </>
              )}
            </>
          )}
        </p>
        {save.error && <Problems title={save.error.message} items={[]} />}
        <Problems title="Not ready to publish" items={problems} />
        {deleted ? (
          <p className="text-sm text-red-700">Marked for deletion. Discard the draft to keep it.</p>
        ) : (
          <div className="space-y-4">
            {isNew && (
              <div className="flex max-w-2xl gap-3 rounded border border-slate-200 bg-white p-3">
                {!from && (
                  <label className="flex-1 text-xs font-semibold text-slate-700">
                    {isDoc ? "Key (the id before the language)" : "Id"}
                    <input
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-sm font-normal"
                      value={newKey}
                      onChange={(e) => setNewKey(e.target.value)}
                      placeholder="e.g. annual-report"
                    />
                  </label>
                )}
                {isDoc && (
                  <label className="text-xs font-semibold text-slate-700">
                    Language
                    <select
                      className="mt-0.5 block rounded border border-slate-300 px-2 py-1 text-sm font-normal"
                      value={locale}
                      onChange={(e) => setLocale(e.target.value)}
                    >
                      {languages.map((l) => (
                        <option key={l.locale} value={l.locale}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p className="self-end pb-1 font-mono text-xs text-slate-500">{recordId}</p>
              </div>
            )}
            {type === "Section" && value?.page && (
              <p className="text-sm">
                Part of{" "}
                <Link
                  className="text-blue-700 hover:underline"
                  to={`/records/Page/${encodeURIComponent(value.page)}`}
                >
                  {value.page}
                </Link>
              </p>
            )}
            {value && (
              <ObjectField
                schema={schema}
                value={value}
                onChange={(v) => setValue(v ?? {})}
                label=""
                languages={languages}
                hide={[...hide, ...META]}
                flat
              />
            )}
            {type === "Page" && value && !isNew && (
              <Sections
                page={value}
                pageId={id}
                onChange={(sections) => setValue({ ...value, sections })}
                onSaved={() => setPreviewKey((k) => k + 1)}
                languages={languages}
              />
            )}
            {value && isDoc && (
              <details
                className="rounded border border-slate-200 bg-white p-3"
                open={isNew && !!from}
              >
                <summary className="cursor-pointer text-sm font-semibold">
                  Translation and provenance
                </summary>
                <div className="mt-3">
                  <ObjectField
                    schema={metaSchema(schema)}
                    value={value}
                    onChange={(v) =>
                      setValue({
                        ...value,
                        ...v,
                        ...Object.fromEntries(
                          META.filter((k) => !(k in (v ?? {}))).map((k) => [k, undefined]),
                        ),
                      })
                    }
                    label=""
                    languages={languages}
                    flat
                  />
                </div>
              </details>
            )}
          </div>
        )}
      </div>
      {preview && !isNew && (
        <aside className="min-w-0">
          <div className="sticky top-4">
            <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
              Preview with drafts · <code>{preview}</code>
              <a
                className="ml-auto text-blue-700"
                href={`/admin/preview${preview}`}
                target="_blank"
                rel="noreferrer"
              >
                Open
              </a>
            </div>
            <iframe
              key={previewKey}
              title="Preview"
              src={`/admin/preview${preview}`}
              className="h-[80vh] w-full rounded border border-slate-300 bg-white"
            />
          </div>
        </aside>
      )}
    </div>
  );
}

/** A page's sections: each its own record, edited in place, in the page's order. */
function Sections(p: {
  page: Json;
  pageId: string;
  onChange: (ids: string[]) => void;
  onSaved: () => void;
  languages: Languages;
}) {
  const ids: string[] = p.page.sections ?? [];
  const qc = useQueryClient();
  const [heading, setHeading] = useState("");
  const move = (i: number, d: number) => {
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    p.onChange(next);
  };
  const add = useMutation({
    mutationFn: async () => {
      const key = p.pageId.slice(0, p.pageId.lastIndexOf("@"));
      const sid = `${key}.${slug(heading) || `s${ids.length}`}@${p.page.locale}`;
      await api.saveDraft("Section", sid, {
        locale: p.page.locale,
        provenance: {},
        page: p.pageId,
        order: ids.length,
        heading,
        level: 2,
      });
      const sections = [...ids, sid];
      await api.saveDraft("Page", p.pageId, { ...p.page, sections });
      p.onChange(sections);
      setHeading("");
    },
    onSuccess: () => (qc.invalidateQueries(), p.onSaved()),
  });
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">
        Sections{" "}
        <span className="font-normal text-slate-500">
          — each is its own record, with its own history. Reordering changes the page; save the page
          draft to keep it.
        </span>
      </h2>
      <ol className="space-y-2">
        {ids.map((sid, i) => (
          <li key={sid}>
            <SectionCard
              id={sid}
              languages={p.languages}
              onSaved={p.onSaved}
              controls={
                <>
                  <button
                    className="text-slate-500 disabled:opacity-30"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    title="Move up"
                  >
                    ↑
                  </button>
                  <button
                    className="text-slate-500 disabled:opacity-30"
                    disabled={i === ids.length - 1}
                    onClick={() => move(i, 1)}
                    title="Move down"
                  >
                    ↓
                  </button>
                  <button
                    className="text-slate-400 hover:text-red-700"
                    onClick={() => p.onChange(ids.filter((x) => x !== sid))}
                    title="Take off the page"
                  >
                    ×
                  </button>
                </>
              }
            />
          </li>
        ))}
      </ol>
      <div className="mt-3 flex max-w-2xl gap-2">
        <input
          className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
          placeholder="New section heading"
          value={heading}
          onChange={(e) => setHeading(e.target.value)}
        />
        <button
          className={btn}
          disabled={!heading.trim() || add.isPending}
          onClick={() => add.mutate()}
        >
          Add section
        </button>
      </div>
    </section>
  );
}

function SectionCard(p: {
  id: string;
  languages: Languages;
  onSaved: () => void;
  controls: React.ReactNode;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const schemas = useQuery({ queryKey: ["schemas"], queryFn: api.schemas });
  const record = useQuery({
    queryKey: ["record", "Section", p.id],
    queryFn: () => api.record("Section", p.id),
  });
  const [value, setValue] = useState<Json | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  useEffect(() => setValue(record.data ? editable(record.data) : null), [record.data]);
  const save = useMutation({
    mutationFn: () => api.saveDraft("Section", p.id, value),
    onSuccess: (r) => (setProblems(r.problems), qc.invalidateQueries(), p.onSaved()),
  });
  const draft = record.data?.draft;
  return (
    <div className="rounded border border-slate-200 bg-white">
      <div className="flex items-center gap-2 px-3 py-2 text-sm">
        <button className="flex-1 text-left" onClick={() => setOpen(!open)}>
          <span className="mr-1 text-slate-400">{open ? "▾" : "▸"}</span>
          {value?.heading || <span className="text-slate-400">(no heading)</span>}{" "}
          {value?.people && (
            <span className="text-xs text-slate-500">· {value.people.entries?.length} people</span>
          )}
        </button>
        <DraftBadge
          kind={
            draft
              ? draft.data === null
                ? "delete"
                : record.data?.published
                  ? "change"
                  : "new"
              : null
          }
        />
        <span className="flex gap-1 text-xs">{p.controls}</span>
      </div>
      {open && value && schemas.data && (
        <div className="space-y-3 border-t border-slate-200 p-3">
          <Problems items={problems} />
          <ObjectField
            schema={schemas.data.Section!}
            value={value}
            onChange={(v) => setValue(v ?? {})}
            label=""
            languages={p.languages}
            hide={["page", "locale", "order"]}
            flat
          />
          <div className="flex gap-2">
            <button className={btnPrimary} disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : "Save section draft"}
            </button>
            <Link
              className="self-center text-xs text-slate-500 hover:underline"
              to={`/records/Section/${encodeURIComponent(p.id)}`}
            >
              Open on its own
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
