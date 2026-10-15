import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  Save,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, editable, type Json } from "../api.ts";
import { ObjectField, type Languages } from "../form.tsx";
import { Button, Card, DraftBadge, input, Notice, PageHeader, when } from "../ui.tsx";

const DOCUMENTS = new Set(["Page", "Section", "Standard", "NewsItem", "SiteSettings"]);
/** Fields about the record rather than its content, shown in their own card. */
const META = ["translationOf", "translationStatus", "provenance"];
const LISTS: Record<string, [string, string]> = {
  Page: ["Pages", "/pages"],
  Standard: ["Pages", "/pages"],
  NewsItem: ["Pages", "/pages"],
  Section: ["Pages", "/pages"],
  Person: ["People", "/records/Person"],
  Organization: ["Organisations", "/records/Organization"],
  Instrument: ["Laws & standards", "/records/Instrument"],
  Asset: ["Images", "/records/Asset"],
  SiteSettings: ["Site settings", "/records/SiteSettings"],
};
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
  const [dirty, setDirty] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [locale, setLocale] = useState(search.get("locale") ?? "en");
  const [problems, setProblems] = useState<string[]>([]);
  const [previewKey, setPreviewKey] = useState(0);
  const [showPreview, setShowPreview] = useState(true);

  // Start from the draft or the published record; a new one from a translation source, or blank.
  useEffect(() => {
    setProblems([]);
    setDirty(false);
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

  const edit = (v: Json) => (setValue(v), setDirty(true));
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
          const src = editable(await api.record("Section", sid));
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
      setDirty(false);
      qc.invalidateQueries();
      setPreviewKey((k) => k + 1);
      if (isNew) nav(`/records/${type}/${encodeURIComponent(recordId)}`, { replace: true });
    },
  });
  const discard = useMutation({
    mutationFn: () => api.discardDraft(type, id),
    onSuccess: () => (qc.invalidateQueries(), setPreviewKey((k) => k + 1)),
  });
  const remove = useMutation({
    mutationFn: () => api.saveDraft(type, id, null),
    onSuccess: () => qc.invalidateQueries(),
  });

  if (!schema || (!isNew && record.isLoading))
    return <p className="text-sm text-slate-500">Loading…</p>;
  if (!isNew && record.error) return <Notice tone="error" title={record.error.message} />;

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
  const hide = [
    "sections",
    ...(type === "Section" ? ["page"] : []),
    ...(isDoc ? ["locale"] : []),
    ...META,
  ];
  const [listLabel, listTo] = LISTS[type] ?? [type, `/records/${type}`];
  const title = isNew
    ? from
      ? "New translation"
      : "New"
    : (value?.title ?? value?.name ?? value?.heading ?? value?.siteName ?? id);
  const language = languages.find((l) => l.locale === (value?.locale ?? locale))?.label;

  return (
    <>
      <PageHeader
        crumbs={[{ label: listLabel, to: listTo }]}
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {status ? (
              <DraftBadge kind={status} />
            ) : (
              <span className="text-emerald-700">Published</span>
            )}
            {isDoc && language && <span>· {language}</span>}
            {!isNew && <span className="font-mono text-xs text-slate-400">· {id}</span>}
            {draft && <span>· draft saved {when(draft.updatedAt)}</span>}
            {dirty && <span className="text-amber-700">· unsaved changes</span>}
          </span>
        }
        actions={
          <>
            {preview && !isNew && (
              <Button
                variant="ghost"
                icon={showPreview ? EyeOff : Eye}
                onClick={() => setShowPreview(!showPreview)}
              >
                {showPreview ? "Hide preview" : "Preview"}
              </Button>
            )}
            {!isNew && draft && (
              <Button icon={Undo2} onClick={() => discard.mutate()}>
                Discard draft
              </Button>
            )}
            {!isNew && !deleted && record.data?.published && (
              <Button
                variant="danger"
                icon={Trash2}
                onClick={() =>
                  confirm("Remove this record from the site when the drafts are next published?") &&
                  remove.mutate()
                }
              >
                Delete
              </Button>
            )}
            <Button
              variant="primary"
              icon={Save}
              busy={save.isPending}
              disabled={!value || (isNew && !from && !newKey) || !!deleted || (!isNew && !dirty)}
              onClick={() => save.mutate()}
            >
              Save draft
            </Button>
          </>
        }
      />

      <div className={preview && showPreview && !isNew ? "grid gap-6 xl:grid-cols-2" : "max-w-3xl"}>
        <div className="min-w-0 space-y-6">
          {save.error && <Notice tone="error" title={save.error.message} />}
          <Notice tone="warning" title="Saved, but not ready to publish yet" items={problems} />
          {deleted ? (
            <Notice tone="error" title="Marked for deletion">
              It comes off the site at the next publish. Discard the draft to keep it.
            </Notice>
          ) : (
            <>
              {isNew && (
                <Card title={from ? "Translate into" : "Identify it"}>
                  <div className="flex flex-wrap items-end gap-4">
                    {!from && (
                      <label className="min-w-56 flex-1">
                        <span className="mb-1.5 block text-sm font-medium text-slate-900">
                          {isDoc ? "Key" : "Id"}
                        </span>
                        <input
                          className={input}
                          value={newKey}
                          onChange={(e) => setNewKey(e.target.value)}
                          placeholder="e.g. annual-report"
                        />
                      </label>
                    )}
                    {isDoc && (
                      <label>
                        <span className="mb-1.5 block text-sm font-medium text-slate-900">
                          Language
                        </span>
                        <select
                          className={`${input} w-auto`}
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
                    <p className="pb-2 font-mono text-xs text-slate-500">{recordId}</p>
                  </div>
                </Card>
              )}
              {type === "Section" && value?.page && (
                <Notice tone="info">
                  Part of the page{" "}
                  <Link
                    className="font-medium underline"
                    to={`/records/Page/${encodeURIComponent(value.page)}`}
                  >
                    {value.page}
                  </Link>
                  .
                </Notice>
              )}
              {value && (
                <Card title="Content">
                  <ObjectField
                    schema={schema}
                    value={value}
                    onChange={(v) => edit(v ?? {})}
                    label=""
                    languages={languages}
                    hide={hide}
                    flat
                  />
                </Card>
              )}
              {type === "Page" && value && !isNew && (
                <Sections
                  page={value}
                  pageId={id}
                  onChange={(sections) => edit({ ...value, sections })}
                  onSaved={() => setPreviewKey((k) => k + 1)}
                  languages={languages}
                />
              )}
              {value && isDoc && (
                <Card
                  title="Translation and provenance"
                  description="How this record relates to its English original, and what it declares about how it was made. Editor, date and note are set when it's published."
                >
                  <ObjectField
                    schema={metaSchema(schema)}
                    value={value}
                    onChange={(v) =>
                      edit({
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
                </Card>
              )}
            </>
          )}
        </div>

        {preview && showPreview && !isNew && (
          <aside className="min-w-0">
            <div className="sticky top-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500">
                <Eye className="size-3.5" />
                <span className="font-medium text-slate-700">Preview with drafts</span>
                <code className="truncate">{preview}</code>
                <a
                  className="ml-auto inline-flex items-center gap-1 font-medium text-brand hover:underline"
                  href={`/admin/preview${preview}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open <ExternalLink className="size-3" />
                </a>
              </div>
              <iframe
                key={previewKey}
                title="Preview"
                src={`/admin/preview${preview}`}
                className="h-[calc(100vh-9rem)] w-full bg-white"
              />
            </div>
            {dirty && (
              <p className="mt-2 text-xs text-slate-500">
                The preview shows saved drafts; save to see your latest changes.
              </p>
            )}
          </aside>
        )}
      </div>
    </>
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
    <Card
      title="Sections"
      description="Each section is its own record, with its own history. Reordering or removing changes the page; save the page's draft to keep it."
      flush
    >
      <ol className="divide-y divide-slate-100">
        {ids.map((sid, i) => (
          <li key={sid}>
            <SectionRow
              id={sid}
              languages={p.languages}
              onSaved={p.onSaved}
              controls={
                <>
                  <button
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    title="Move up"
                  >
                    <ChevronUp className="size-4" />
                  </button>
                  <button
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                    disabled={i === ids.length - 1}
                    onClick={() => move(i, 1)}
                    title="Move down"
                  >
                    <ChevronDown className="size-4" />
                  </button>
                  <button
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                    onClick={() => p.onChange(ids.filter((x) => x !== sid))}
                    title="Take off the page"
                  >
                    <X className="size-4" />
                  </button>
                </>
              }
            />
          </li>
        ))}
      </ol>
      <div className="flex gap-2 border-t border-slate-100 px-5 py-4">
        <input
          className={input}
          placeholder="New section heading"
          value={heading}
          onChange={(e) => setHeading(e.target.value)}
        />
        <Button
          icon={Plus}
          busy={add.isPending}
          disabled={!heading.trim()}
          onClick={() => add.mutate()}
        >
          Add section
        </Button>
      </div>
    </Card>
  );
}

function SectionRow(p: {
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
    <div>
      <div className="flex items-center gap-2 px-5 py-3">
        <button
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
          onClick={() => setOpen(!open)}
        >
          {open ? (
            <ChevronDown className="size-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronRight className="size-4 shrink-0 text-slate-400" />
          )}
          <span className="truncate font-medium text-slate-900">
            {value?.heading || <span className="font-normal text-slate-400">No heading</span>}
          </span>
          {value?.people && (
            <span className="shrink-0 text-xs text-slate-500">
              {value.people.entries?.length} people
            </span>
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
        <span className="flex shrink-0 items-center">{p.controls}</span>
      </div>
      {open && value && schemas.data && (
        <div className="space-y-4 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
          <Notice tone="warning" items={problems} />
          <ObjectField
            schema={schemas.data.Section!}
            value={value}
            onChange={(v) => setValue(v ?? {})}
            label=""
            languages={p.languages}
            hide={["page", "locale", "order", ...META]}
            flat
          />
          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              icon={Save}
              busy={save.isPending}
              onClick={() => save.mutate()}
            >
              Save section
            </Button>
            <Link
              className="text-xs font-medium text-slate-500 hover:text-brand"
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
