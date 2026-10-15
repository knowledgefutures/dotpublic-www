// /records/:type/:id: each kind of record gets the editor made for it. Pages, standards and
// news are documents (routes/document.tsx); people, organisations, laws and images have
// their own layouts (routes/entity.tsx); anything else, the site settings among them, gets a
// form built from its schema.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Languages as LanguagesIcon, Plus, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { api, editable, type Json } from "../api.ts";
import { useAutosave } from "../autosave.ts";
import { AboutThisVersion } from "../blocks.tsx";
import {
  EditLocale,
  Labeled,
  LanguageMenu,
  Menu,
  Sheet,
  useLanguages,
  useRecords,
} from "../controls.tsx";
import {
  createDoc,
  createTranslation,
  DOC_LABEL,
  DOC_TYPES,
  explain,
  slug,
  type DocType,
} from "../docs.ts";
import { ObjectField } from "../form.tsx";
import { Button, Card, DraftBadge, input, Notice, PageHeader } from "../ui.tsx";
import { DocumentEditor, SaveStatus } from "./document.tsx";
import { Crumb, ENTITY_TYPES, EntityEditor, NewEntity, type EntityType } from "./entity.tsx";

/** Fields about the record rather than its content: in the settings panel. */
const META = ["translationOf", "translationStatus", "provenance", "locale"];

export function RecordEditor() {
  const { type = "", id = "" } = useParams();
  const [search] = useSearchParams();
  if (type === "Section") return <SectionRedirect id={id} />;
  if (DOC_TYPES.has(type))
    return id === "new" ? (
      <NewDocument type={type as DocType} from={search.get("from")} locale={search.get("locale")} />
    ) : (
      <DocumentEditor key={id} type={type as DocType} id={id} />
    );
  if (ENTITY_TYPES.has(type))
    return id === "new" ? (
      <NewEntity type={type as EntityType} />
    ) : (
      <EntityEditor key={id} type={type as EntityType} id={id} />
    );
  return <SchemaEditor key={`${type}/${id}`} type={type} id={id} />;
}

/** A section is edited on its page. */
function SectionRedirect(p: { id: string }) {
  const r = useQuery({
    queryKey: ["record", "Section", p.id],
    queryFn: () => api.record("Section", p.id),
  });
  const page = (r.data?.draft?.data ?? r.data?.published)?.page;
  if (r.error) return <Notice tone="error" title={(r.error as Error).message} />;
  if (!page) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <Navigate
      replace
      to={`/records/Page/${encodeURIComponent(page)}?section=${encodeURIComponent(p.id)}`}
    />
  );
}

function NewDocument(p: { type: DocType; from: string | null; locale: string | null }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const languages = useLanguages();
  const standards = useRecords("Standard");
  const [title, setTitle] = useState("");
  const [key, setKey] = useState("");
  const [touched, setTouched] = useState(false);
  const [locale, setLocale] = useState(p.locale ?? "en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = useQuery({
    queryKey: ["record", p.type, p.from],
    queryFn: () => api.record(p.type, p.from!),
    enabled: !!p.from,
  });
  const noun = DOC_LABEL[p.type];
  const language = languages.find((l) => l.locale === locale)?.label ?? locale;
  const run = async (f: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      const id = await f();
      await qc.invalidateQueries();
      nav(`/records/${p.type}/${encodeURIComponent(id)}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (p.from) {
    const src = source.data && editable(source.data);
    return (
      <div className="max-w-xl">
        <Crumb label="Pages" to="/pages" />
        <h1 className="mb-4 text-2xl font-semibold tracking-tight text-slate-900">
          New translation
        </h1>
        <Card>
          <p className="text-sm text-slate-700">
            A {language} copy of <strong>{src?.title ?? src?.name ?? p.from}</strong>
            {p.type === "Page" ? ", with its sections," : ""} to translate in place. It's linked to
            the English, so the site can say when the English has changed since.
          </p>
          {error && (
            <div className="mt-3">
              <Notice tone="error" title={error} />
            </div>
          )}
          <Button
            className="mt-4"
            variant="primary"
            icon={LanguagesIcon}
            busy={busy}
            disabled={!src}
            onClick={() => run(() => createTranslation(p.type, p.from!, locale))}
          >
            Start the {language} translation
          </Button>
        </Card>
      </div>
    );
  }

  const finalKey = touched ? key : slug(title);
  return (
    <div className="max-w-xl">
      <Crumb label="Pages" to="/pages" />
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-slate-900">New {noun}</h1>
      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() =>
              createDoc(p.type, {
                title,
                key: finalKey,
                locale,
                order: standards.rows.filter((r) => r.locale === "en").length,
              }),
            );
          }}
        >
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
            hint={`${p.type === "Page" ? "" : p.type === "Standard" ? "/standards" : "/news"}/${finalKey || "…"}/ — also its id, which is permanent.`}
          >
            <input
              className={`${input} font-mono`}
              value={finalKey}
              onChange={(e) => (setTouched(true), setKey(slug(e.target.value)))}
            />
          </Labeled>
          <Labeled label="Language">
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
          </Labeled>
          {error && <Notice tone="error" title={error} />}
          <Button
            type="submit"
            variant="primary"
            icon={Plus}
            busy={busy}
            disabled={!title.trim() || !finalKey}
          >
            Create {noun}
          </Button>
        </form>
      </Card>
    </div>
  );
}

const TITLES: Record<string, string> = { SiteSettings: "Site settings" };

/** Any other record: a form from its schema, saved as you go. */
function SchemaEditor(p: { type: string; id: string }) {
  const { type, id } = p;
  const qc = useQueryClient();
  const languages = useLanguages();
  const schemas = useQuery({ queryKey: ["schemas"], queryFn: api.schemas });
  const loaded = useQuery({
    queryKey: ["doc", type, id],
    queryFn: () => api.record(type, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  const [value, setValue] = useState<Json | null>(null);
  useEffect(() => setValue(loaded.data ? editable(loaded.data) : null), [loaded.data]);
  const saver = useAutosave();
  const edit = useCallback(
    (next: Json) => {
      setValue(next);
      saver.save(type, id, next);
    },
    [saver.save, type, id],
  );
  const overview = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const draft = overview.data?.drafts.find((d) => d.type === type && d.id === id);
  const [settings, setSettings] = useState(false);
  const nav = useNavigate();
  const siblings = useRecords(type);
  const schema = schemas.data?.[type];

  if (loaded.error) return <Notice tone="error" title={(loaded.error as Error).message} />;
  if (!schema || !loaded.data) return <p className="text-sm text-slate-500">Loading…</p>;
  const isDoc = !!schema.properties?.provenance;
  const locale: string | undefined = value?.locale;
  const problems = explain(saver.problems[`${type}/${id}`] ?? draft?.problems);
  const discard = async () => {
    if (!confirm("Discard the unpublished changes?")) return;
    await saver.flush();
    await api.discardDraft(type, id);
    await qc.invalidateQueries();
    await loaded.refetch();
  };

  return (
    <EditLocale.Provider value={{ locale: locale ?? "en", languages }}>
      <PageHeader
        crumbs={[{ label: TITLES[type] ?? type, to: `/records/${type}` }]}
        title={TITLES[type] ?? value?.title ?? value?.name ?? id}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {draft ? (
              <DraftBadge kind={draft.kind} />
            ) : (
              <span className="text-emerald-700">Published</span>
            )}
            <span className="font-mono text-xs text-slate-400">{id}</span>
            <SaveStatus state={saver.state} onRetry={saver.flush} />
          </span>
        }
        actions={
          <>
            {locale && (
              <LanguageMenu
                value={locale}
                languages={languages}
                suffix={(l) =>
                  siblings.byId.has(id.replace(/@[^@]+$/, `@${l}`)) ? undefined : "None yet"
                }
                onChange={(l) => {
                  const other = id.replace(/@[^@]+$/, `@${l}`);
                  if (siblings.byId.has(other))
                    nav(`/records/${type}/${encodeURIComponent(other)}`);
                }}
              />
            )}
            {isDoc && <Button onClick={() => setSettings(true)}>Translation and provenance</Button>}
            <Menu
              items={[
                draft && { label: "Discard unpublished changes", icon: Undo2, onSelect: discard },
                type !== "SiteSettings" && {
                  label: "Delete",
                  icon: Trash2,
                  danger: true,
                  onSelect: () => {
                    if (!confirm("Delete this record at the next publish?")) return;
                    setValue(null);
                    saver.save(type, id, null);
                  },
                },
              ]}
            />
          </>
        }
      />
      <div className="max-w-3xl space-y-4">
        {problems.length > 0 && (
          <Notice tone="warning" title="Saved, but not ready to publish" items={problems} />
        )}
        {value === null ? (
          <Notice tone="error" title="Marked for deletion">
            It comes off the site at the next publish.
          </Notice>
        ) : (
          <Card>
            <ObjectField
              schema={schema}
              value={value}
              onChange={(v) => edit(v ?? {})}
              label=""
              hide={META}
              flat
            />
          </Card>
        )}
      </div>
      {isDoc && value && (
        <Sheet
          open={settings}
          onClose={() => setSettings(false)}
          title="Translation and provenance"
        >
          <AboutThisVersion type={type} doc={value} onDoc={edit} />
        </Sheet>
      )}
    </EditLocale.Provider>
  );
}
