// The editor for pages, standards and news: the document as one column in reading order,
// every part edited in place and saved as you go. A page's sections stay records of their
// own (each with its own history in Underlay) but are written here as one document.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Heading1,
  Heading2,
  Languages as LanguagesIcon,
  Loader2,
  Plus,
  Replace,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, type Json } from "../api.ts";
import { useAutosave, type SaveState } from "../autosave.ts";
import {
  AboutThisVersion,
  English,
  LEDE,
  NewsBody,
  NewsHead,
  NewsSettings,
  PageSettings,
  put,
  SectionBlock,
  StandardBody,
  StandardSettings,
  TITLE,
} from "../blocks.tsx";
import type { Editor } from "@tiptap/react";
import {
  AutoText,
  Labeled,
  LanguageMenu,
  Menu,
  Sheet,
  SheetSection,
  Sortable,
  useLanguages,
} from "../controls.tsx";
import { FormatBar, FormatBarContext } from "../rich-text.tsx";
import {
  createTranslation,
  DOC_LABEL,
  duplicateDoc,
  explain,
  keyOf,
  loadDoc,
  relocale,
  replaceContent,
  sitePath,
  slug,
  type DocType,
} from "../docs.ts";
import { Button, DraftBadge, input, Notice } from "../ui.tsx";

const k = (type: string, id: string) => `${type}/${id}`;

export function DocumentEditor(p: { type: DocType; id: string }) {
  const { type, id } = p;
  const qc = useQueryClient();
  const nav = useNavigate();
  const [search] = useSearchParams();
  const languages = useLanguages();
  const loaded = useQuery({
    queryKey: ["doc", type, id],
    queryFn: () => loadDoc(type, id),
    staleTime: Infinity,
    gcTime: 0,
  });

  // The document as being edited. Server state seeds it once per load; after that it's ours.
  const [doc, setDoc] = useState<Json | null>(null);
  const [sections, setSections] = useState<Record<string, Json | null>>({});
  const [published, setPublished] = useState<Set<string>>(new Set());
  useEffect(() => {
    const d = loaded.data;
    if (!d) return;
    setDoc(d.main.data);
    setSections(Object.fromEntries(d.sections.map((s) => [s.id, s.data])));
    setPublished(
      new Set(
        [
          d.main.published && k(type, id),
          ...d.sections.filter((s) => s.published).map((s) => k("Section", s.id)),
        ].filter(Boolean) as string[],
      ),
    );
  }, [loaded.data, type, id]);

  const preview = usePreview();
  const saver = useAutosave({ onSaved: preview.reload });
  const editDoc = useCallback(
    (next: Json) => {
      setDoc(next);
      saver.save(type, id, next);
    },
    [saver.save, type, id],
  );
  const editSection = useCallback(
    (sid: string, next: Json) => {
      setSections((s) => ({ ...s, [sid]: next }));
      saver.save("Section", sid, next);
    },
    [saver.save],
  );

  const overview = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const sectionIds: string[] = type === "Page" ? (doc?.sections ?? []) : [];
  const keys = [k(type, id), ...sectionIds.map((s) => k("Section", s))];
  const drafts = (overview.data?.drafts ?? []).filter((d) => keys.includes(k(d.type, d.id)));
  const mainDraft = drafts.find((d) => d.type === type && d.id === id);
  const status = mainDraft?.kind ?? (drafts.length ? "change" : null);

  // The other languages of this document.
  const pages = useQuery({ queryKey: ["pages"], queryFn: api.pages });
  const group = pages.data?.groups.find(
    (g) => g.type === type && Object.values(g.items).some((it) => it.id === id),
  );
  const locale: string = doc?.locale ?? id.slice(id.lastIndexOf("@") + 1);
  const isTranslation = !!doc?.translationOf;
  const [showEnglish, setShowEnglish] = useState(true);
  const english = useQuery({
    queryKey: ["doc", type, doc?.translationOf],
    queryFn: () => loadDoc(type, doc!.translationOf),
    enabled: isTranslation,
    staleTime: Infinity,
  });
  const englishSection = (sid: string) => {
    const s = sections[sid];
    const enId = s?.translationOf ?? relocale(sid, "en");
    return english.data?.sections.find((x) => x.id === enId)?.data ?? null;
  };

  const [focused, setFocused] = useState<Editor | null>(null);
  const formatBar = useMemo(
    () => ({
      focus: (e: Editor) => setFocused(e),
      gone: (e: Editor) => setFocused((cur) => (cur === e ? null : cur)),
    }),
    [],
  );
  const [settings, setSettings] = useState(false);
  const [sheet, setSheet] = useState<"duplicate" | "replace" | null>(null);
  const [showPreview, setShowPreview] = useRemembered("dp.admin.preview", false);
  const [busy, setBusy] = useState<string | null>(null);
  const highlight = search.get("section");
  useEffect(() => {
    if (!highlight || !doc) return;
    document.getElementById(`section-${highlight}`)?.scrollIntoView({ block: "center" });
  }, [highlight, !!doc]);

  if (loaded.error) return <Notice tone="error" title={(loaded.error as Error).message} />;
  if (!doc && loaded.data?.main.data === null)
    return (
      <Notice tone="error" title="Marked for deletion">
        This {DOC_LABEL[type]} comes off the site at the next publish.{" "}
        <button className="font-medium underline" onClick={() => discardAll()}>
          Keep it
        </button>
      </Notice>
    );
  if (!doc) return <p className="text-sm text-slate-500">Loading…</p>;

  async function discardAll() {
    if (!confirm("Discard every unpublished change to this page, its sections included?")) return;
    setBusy("discard");
    await saver.flush();
    for (const d of drafts) await api.discardDraft(d.type, d.id);
    await qc.invalidateQueries();
    await loaded.refetch();
    preview.reload();
    setBusy(null);
  }
  async function removeDoc() {
    if (!confirm(`Take this ${DOC_LABEL[type]} off the site at the next publish?`)) return;
    await saver.flush();
    const writes = [
      { type, id, data: null },
      ...sectionIds
        .filter((s) => published.has(k("Section", s)))
        .map((s) => ({ type: "Section", id: s, data: null })),
    ];
    await api.saveDrafts(writes);
    await qc.invalidateQueries();
    await loaded.refetch();
  }
  async function unpublishDoc() {
    const note = prompt(
      `Take this ${DOC_LABEL[type]} off the site now? It stays here as a draft, to publish again when it's ready. Why?`,
      `Unpublished ${title || id}`,
    );
    if (!note?.trim()) return;
    setBusy("unpublish");
    try {
      await saver.flush();
      await api.unpublish(type, id, note);
      await qc.invalidateQueries();
      await loaded.refetch();
      preview.reload();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function translate(to: string) {
    setBusy("translate");
    try {
      await saver.flush();
      const from = group?.items.en?.id ?? doc!.translationOf ?? id;
      const nid = await createTranslation(type, from, to);
      await qc.invalidateQueries();
      nav(`/records/${type}/${encodeURIComponent(nid)}`);
    } finally {
      setBusy(null);
    }
  }

  // ── Sections ─────────────────────────────────────────────────────────────────
  const reorder = (ids: string[]) => {
    editDoc({ ...doc, sections: ids });
    ids.forEach((sid, i) => {
      const s = sections[sid];
      if (s && s.order !== i) editSection(sid, { ...s, order: i });
    });
  };
  const addSection = (at: number, heading: string) => {
    const base = `${keyOf(id)}.${slug(heading) || "section"}`;
    let sid = `${base}@${locale}`;
    for (let n = 2; sectionIds.includes(sid) || sections[sid] !== undefined; n++)
      sid = `${base}-${n}@${locale}`;
    const ids = [...sectionIds];
    ids.splice(at, 0, sid);
    const data: Json = { locale, provenance: {}, page: id, order: at, level: 2 };
    if (heading) data.heading = heading;
    setSections((s) => ({ ...s, [sid]: data }));
    saver.save("Section", sid, data);
    reorder(ids);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`#section-${CSS.escape(sid)} .ProseMirror`)?.focus(),
    );
  };
  const removeSection = async (sid: string) => {
    if (!confirm("Remove this section from the page?")) return;
    reorder(sectionIds.filter((s) => s !== sid));
    if (published.has(k("Section", sid))) saver.save("Section", sid, null);
    else {
      await saver.flush();
      await api.discardDraft("Section", sid).catch(() => {});
    }
  };

  const path = sitePath(type, doc);
  const title = type === "Standard" ? doc.name : doc.title;
  const titleKey = type === "Standard" ? "name" : "title";
  const mainProblems = explain(saver.problems[k(type, id)] ?? mainDraft?.problems);
  const en = isTranslation ? english.data?.main.data : null;
  const languageOf = (l: string) => languages.find((x) => x.locale === l)?.label ?? l;

  return (
    <FormatBarContext.Provider value={formatBar}>
      <header className="sticky top-0 z-20 -mx-8 -mt-8 mb-6 border-b border-slate-200 bg-slate-50 px-8 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <nav className="flex items-center gap-1.5 text-xs text-slate-500">
              <Link to="/pages" className="hover:text-slate-800">
                Pages
              </Link>
              <span className="text-slate-300">/</span>
              <span className="truncate">{title || "Untitled"}</span>
            </nav>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
              {status ? (
                <DraftBadge kind={status} />
              ) : (
                <span className="text-xs font-medium text-emerald-700">Published</span>
              )}
              <span className="text-xs text-slate-500">
                {status ? "Not yet on the site. Publish to put it there." : "As it is on the site."}
              </span>
              <SaveStatus state={saver.state} onRetry={saver.flush} />
            </div>
          </div>
          <FormatBar editor={focused} />
          <LanguageMenu
            value={locale}
            languages={languages}
            suffix={(l) => (group?.items[l] ? undefined : "Translate")}
            onChange={(l) => {
              if (l === locale) return;
              const there = group?.items[l];
              if (there) nav(`/records/${type}/${encodeURIComponent(there.id)}`);
              else if (confirm(`Start a ${languageOf(l)} translation of this ${DOC_LABEL[type]}?`))
                void translate(l);
            }}
          />
          {isTranslation && (
            <Button
              variant="ghost"
              icon={LanguagesIcon}
              aria-pressed={showEnglish}
              onClick={() => setShowEnglish(!showEnglish)}
            >
              {showEnglish ? "Hide English" : "Show English"}
            </Button>
          )}
          {path && (
            <Button
              variant="ghost"
              icon={showPreview ? EyeOff : Eye}
              onClick={() => setShowPreview(!showPreview)}
            >
              {showPreview ? "Hide preview" : "Preview"}
            </Button>
          )}
          <Button icon={SlidersHorizontal} onClick={() => setSettings(true)}>
            Settings
          </Button>
          <Menu
            items={[
              drafts.length > 0 && {
                label: "Discard unpublished changes",
                icon: Undo2,
                onSelect: discardAll,
              },
              !!path && {
                label: "Open the preview in a new tab",
                icon: ExternalLink,
                onSelect: () => window.open(`/admin/preview${path}`, "_blank"),
              },
              !!path &&
                !status && {
                  label: "Open on the site",
                  icon: ExternalLink,
                  onSelect: () => window.open(path, "_blank"),
                },
              {
                label: `Duplicate this ${DOC_LABEL[type]}`,
                icon: Copy,
                onSelect: () => setSheet("duplicate"),
              },
              type === "Page" && {
                label: "Replace the text with another page's",
                icon: Replace,
                onSelect: () => setSheet("replace"),
              },
              published.has(k(type, id)) && {
                label: "Unpublish (keep as a draft)",
                icon: EyeOff,
                onSelect: unpublishDoc,
              },
              {
                label: `Delete this ${DOC_LABEL[type]}`,
                icon: Trash2,
                danger: true,
                onSelect: removeDoc,
              },
            ]}
          />
        </div>
      </header>

      {busy === "translate" && <Notice tone="info" title="Making the translation…" />}

      <div className={path && showPreview ? "grid gap-6 xl:grid-cols-2" : ""}>
        <div className="mx-auto w-full max-w-[52rem] min-w-0 space-y-4">
          {mainProblems.length > 0 && (
            <Notice tone="warning" title="Saved, but not ready to publish" items={mainProblems} />
          )}
          <article className="rounded-xl border border-slate-200 bg-white py-10 pr-10 pl-14 shadow-sm">
            {type === "NewsItem" && <NewsHead doc={doc} onDoc={editDoc} />}
            {en && showEnglish && <English text={en[titleKey]} />}
            <AutoText
              className={TITLE}
              value={doc[titleKey]}
              placeholder="Title"
              aria-label="Title"
              lang={locale}
              onChange={(v) => editDoc(put(doc, titleKey, v))}
            />
            {(type === "Standard" || type === "NewsItem") && (
              <div className="mt-3">
                {en && showEnglish && (
                  <English text={en[type === "Standard" ? "summary" : "standfirst"]} />
                )}
                <AutoText
                  className={LEDE}
                  value={doc[type === "Standard" ? "summary" : "standfirst"]}
                  placeholder={
                    type === "Standard"
                      ? "One sentence: what it asks for"
                      : "The standfirst: the story in a sentence or two"
                  }
                  aria-label={type === "Standard" ? "Summary" : "Standfirst"}
                  lang={locale}
                  onChange={(v) =>
                    editDoc(put(doc, type === "Standard" ? "summary" : "standfirst", v))
                  }
                />
              </div>
            )}
            <div className="mt-8">
              {type === "Page" && (
                <PageSections
                  ids={sectionIds}
                  sections={sections}
                  locale={locale}
                  showEnglish={isTranslation && showEnglish}
                  english={englishSection}
                  problems={(sid) =>
                    explain(
                      saver.problems[k("Section", sid)] ??
                        overview.data?.drafts.find((d) => d.type === "Section" && d.id === sid)
                          ?.problems,
                    )
                  }
                  highlight={highlight}
                  onSection={editSection}
                  onReorder={reorder}
                  onAdd={addSection}
                  onRemove={removeSection}
                />
              )}
              {type === "Standard" && (
                <StandardBody
                  doc={doc}
                  onDoc={editDoc}
                  english={en}
                  showEnglish={isTranslation && showEnglish}
                  locale={locale}
                />
              )}
              {type === "NewsItem" && (
                <NewsBody
                  doc={doc}
                  onDoc={editDoc}
                  english={en}
                  showEnglish={isTranslation && showEnglish}
                  locale={locale}
                />
              )}
            </div>
          </article>
        </div>
        {path && showPreview && (
          <PreviewPane path={path} preview={preview} pending={saver.state.kind === "pending"} />
        )}
      </div>

      <Sheet
        open={settings}
        onClose={() => setSettings(false)}
        title={`${DOC_LABEL[type][0]!.toUpperCase()}${DOC_LABEL[type].slice(1)} settings`}
        description={`${languageOf(locale)} · ${id}`}
      >
        {type === "Page" && <PageSettings doc={doc} onDoc={editDoc} />}
        {type === "Standard" && <StandardSettings doc={doc} onDoc={editDoc} />}
        {type === "NewsItem" && <NewsSettings doc={doc} onDoc={editDoc} />}
        <AboutThisVersion type={type} doc={doc} onDoc={editDoc} />
      </Sheet>
      <Sheet
        open={sheet === "duplicate"}
        onClose={() => setSheet(null)}
        title={`Duplicate this ${DOC_LABEL[type]}`}
      >
        {sheet === "duplicate" && (
          <DuplicateForm
            type={type}
            title={title ?? ""}
            onDuplicate={async (p) => {
              await saver.flush();
              const nid = await duplicateDoc(type, id, p);
              await qc.invalidateQueries();
              setSheet(null);
              nav(`/records/${type}/${encodeURIComponent(nid)}`);
            }}
          />
        )}
      </Sheet>
      <Sheet
        open={sheet === "replace"}
        onClose={() => setSheet(null)}
        title="Replace the text with another page's"
      >
        {sheet === "replace" && (
          <ReplaceForm
            pages={(pages.data?.groups ?? [])
              .filter((g) => g.type === "Page")
              .flatMap((g) => {
                const it = g.items[locale];
                return it && it.id !== id && it.draft !== "delete" ? [it] : [];
              })
              .sort((a, b) => a.title.localeCompare(b.title))}
            onReplace={async (fromId) => {
              await saver.flush();
              await replaceContent(id, fromId);
              await qc.invalidateQueries();
              await loaded.refetch();
              preview.reload();
              setSheet(null);
            }}
          />
        )}
      </Sheet>
    </FormatBarContext.Provider>
  );
}

export function SaveStatus(p: { state: SaveState; onRetry: () => void }) {
  const s = p.state;
  if (s.kind === "idle") return null;
  if (s.kind === "error")
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
        <CloudOff className="size-3.5" /> Couldn't save: {s.message}{" "}
        <button className="underline" onClick={p.onRetry}>
          Try again
        </button>
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-500" aria-live="polite">
      {s.kind === "saved" ? (
        <>
          <Check className="size-3.5 text-emerald-600" /> Draft saved
        </>
      ) : (
        <>
          <Loader2 className="size-3.5 animate-spin" /> Saving…
        </>
      )}
    </span>
  );
}

function PageSections(p: {
  ids: string[];
  sections: Record<string, Json | null>;
  locale: string;
  showEnglish: boolean;
  english: (sid: string) => Json | null;
  problems: (sid: string) => string[];
  highlight: string | null;
  onSection: (sid: string, next: Json) => void;
  onReorder: (ids: string[]) => void;
  onAdd: (at: number, heading: string) => void;
  onRemove: (sid: string) => void;
}) {
  return (
    <>
      <Sortable
        items={p.ids}
        keyOf={(sid) => sid}
        onReorder={p.onReorder}
        className="space-y-1"
        render={(sid, i, handle) => {
          const s = p.sections[sid];
          if (!s)
            return (
              <p className="rounded-md bg-red-50 px-3 py-2 font-sans text-sm text-red-800">
                Section {sid} is missing.{" "}
                <button
                  className="underline"
                  onClick={() => p.onReorder(p.ids.filter((x) => x !== sid))}
                >
                  Take it off the page
                </button>
              </p>
            );
          return (
            <div id={`section-${sid}`}>
              <SectionBlock
                section={s}
                onChange={(next) => p.onSection(sid, next)}
                english={p.english(sid)}
                showEnglish={p.showEnglish}
                locale={p.locale}
                problems={p.problems(sid)}
                highlight={p.highlight === sid}
                handle={handle}
                menu={
                  <Menu
                    label="Section"
                    items={[
                      {
                        label: "Main heading",
                        icon: Heading1,
                        checked: s.level !== 2,
                        onSelect: () => p.onSection(sid, put(s, "level", undefined)),
                      },
                      {
                        label: "Subheading",
                        icon: Heading2,
                        checked: s.level === 2,
                        onSelect: () => p.onSection(sid, { ...s, level: 2 }),
                      },
                      !s.people && {
                        label: "Add a list of people",
                        icon: Users,
                        onSelect: () =>
                          p.onSection(sid, { ...s, people: { display: "cards", entries: [] } }),
                      },
                      s.people &&
                        s.bodyAfter === undefined && {
                          label: "Add text after the people",
                          icon: Plus,
                          onSelect: () => p.onSection(sid, { ...s, bodyAfter: "" }),
                        },
                      s.people && {
                        label: "Remove the list of people",
                        icon: Users,
                        onSelect: () =>
                          p.onSection(
                            sid,
                            put(put(s, "people", undefined), "bodyAfter", undefined),
                          ),
                      },
                      { label: "Add a section above", icon: Plus, onSelect: () => p.onAdd(i, "") },
                      {
                        label: "Remove section",
                        icon: Trash2,
                        danger: true,
                        onSelect: () => p.onRemove(sid),
                      },
                    ]}
                  />
                }
              />
            </div>
          );
        }}
      />
      <AddSection onAdd={(heading) => p.onAdd(p.ids.length, heading)} empty={!p.ids.length} />
    </>
  );
}

function AddSection(p: { onAdd: (heading: string) => void; empty: boolean }) {
  const [open, setOpen] = useState(p.empty);
  const [heading, setHeading] = useState("");
  if (!open)
    return (
      <button
        type="button"
        className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 py-3 font-sans text-sm font-medium text-slate-500 hover:border-brand hover:text-brand"
        onClick={() => setOpen(true)}
      >
        <Plus className="size-4" /> Add a section
      </button>
    );
  const add = () => {
    p.onAdd(heading.trim());
    setHeading("");
    setOpen(false);
  };
  return (
    <form
      className="mt-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <input
        autoFocus
        className={input}
        placeholder="The new section's heading (optional)"
        value={heading}
        onChange={(e) => setHeading(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      />
      <Button type="submit" variant="primary" icon={Plus}>
        Add
      </Button>
      {!p.empty && (
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      )}
    </form>
  );
}

// ── Preview ──────────────────────────────────────────────────────────────────────

/** A per-viewer preference, kept in this browser when it can be. */
function DuplicateForm(p: {
  type: DocType;
  title: string;
  onDuplicate: (p: { title: string; key: string }) => Promise<void>;
}) {
  const [title, setTitle] = useState(`${p.title} (copy)`);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finalKey = key ?? slug(title);
  const prefix = p.type === "Page" ? "" : p.type === "Standard" ? "/standards" : "/news";
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await p.onDuplicate({ title: title.trim(), key: finalKey });
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <p className="text-sm text-slate-600">
        A draft copy{p.type === "Page" ? ", with its sections," : ""} at a new address. It starts
        with no history and no translations, and isn't on the site until it's published.
      </p>
      <Labeled label="Title" required>
        <input
          autoFocus
          className={input}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Labeled>
      <Labeled
        label="Address"
        hint={`${prefix}/${finalKey || "…"}/ (also its id, which is permanent)`}
      >
        <input
          className={`${input} font-mono`}
          value={finalKey}
          onChange={(e) => setKey(slug(e.target.value))}
        />
      </Labeled>
      {error && <Notice tone="error" title={error} />}
      <Button
        type="submit"
        variant="primary"
        icon={Copy}
        busy={busy}
        disabled={!title.trim() || !finalKey}
      >
        Duplicate
      </Button>
    </form>
  );
}

function ReplaceForm(p: {
  pages: { id: string; title: string; draft: string | null }[];
  onReplace: (fromId: string) => Promise<void>;
}) {
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await p.onReplace(from);
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <SheetSection title="What changes">
        <p className="text-sm text-slate-600">
          This page's sections, layout, sidebar, and related links become copies of the other
          page's, as drafts. It keeps its address, title, description, breadcrumb, history, and
          translations, and the translations are marked outdated until they're updated. Nothing
          changes on the site until you publish.
        </p>
        <p className="text-sm text-slate-600">
          The other page stays as it is. Unpublish or delete it afterwards if it's no longer needed.
        </p>
      </SheetSection>
      <Labeled label="Take the text from">
        <select className={input} value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">Choose a page…</option>
          {p.pages.map((it) => (
            <option key={it.id} value={it.id}>
              {it.title}
              {it.draft === "new" ? " (draft)" : ""}
            </option>
          ))}
        </select>
      </Labeled>
      {error && <Notice tone="error" title={error} />}
      <Button type="submit" variant="primary" icon={Replace} busy={busy} disabled={!from}>
        Replace the text
      </Button>
    </form>
  );
}

function useRemembered(key: string, initial: boolean) {
  const [v, setV] = useState(() => {
    try {
      const s = localStorage.getItem(key);
      return s === null ? initial : s === "1";
    } catch {
      return initial;
    }
  });
  const set = (next: boolean) => {
    setV(next);
    try {
      localStorage.setItem(key, next ? "1" : "0");
    } catch {}
  };
  return [v, set] as const;
}

function usePreview() {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const scroll = useRef(0);
  const reload = useCallback(() => {
    const w = frame.current?.contentWindow;
    if (!w) return;
    scroll.current = w.scrollY;
    w.location.reload();
  }, []);
  const onLoad = useCallback(() => {
    frame.current?.contentWindow?.scrollTo(0, scroll.current);
  }, []);
  return useMemo(() => ({ frame, reload, onLoad }), [reload, onLoad]);
}

function PreviewPane(p: {
  path: string;
  preview: ReturnType<typeof usePreview>;
  pending: boolean;
}) {
  return (
    <aside className="min-w-0">
      <div className="sticky top-24 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          <Eye className="size-3.5" />
          <span className="font-medium text-slate-700">Preview</span>
          <code className="truncate">{p.path}</code>
          {p.pending && (
            <span className="inline-flex items-center gap-1 text-amber-700">
              <AlertTriangle className="size-3" /> updating after the save
            </span>
          )}
          <a
            className="ml-auto inline-flex items-center gap-1 font-medium text-brand hover:underline"
            href={`/admin/preview${p.path}`}
            target="_blank"
            rel="noreferrer"
          >
            Open <ExternalLink className="size-3" />
          </a>
        </div>
        <iframe
          ref={p.preview.frame}
          onLoad={p.preview.onLoad}
          title="Preview"
          src={`/admin/preview${p.path}`}
          className="h-[calc(100vh-11rem)] w-full bg-white"
        />
      </div>
    </aside>
  );
}
