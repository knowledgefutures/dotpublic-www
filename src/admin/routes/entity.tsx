// People, organisations, laws and standards, and images: one record each, shared by every
// language and every page that shows them. A short layout per type, the main fields first,
// and where each is used.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Trash2, Undo2, Upload } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { assetHash } from "../../shared/asset-ref.ts";
import { api, editable, type Json } from "../api.ts";
import { useAutosave } from "../autosave.ts";
import { ImageField, put, UploadImage } from "../blocks.tsx";
import {
  EditLocale,
  LanguageMenu,
  Labeled,
  LinkList,
  LocalizedInput,
  Menu,
  Thumb,
  useLanguages,
  useRecords,
} from "../controls.tsx";
import { explain, slug } from "../docs.ts";
import { Button, Card, DraftBadge, input, Notice } from "../ui.tsx";
import { SaveStatus } from "./document.tsx";

export type EntityType = "Person" | "Organization" | "Instrument" | "Asset";
export const ENTITY_TYPES = new Set<string>(["Person", "Organization", "Instrument", "Asset"]);
const LIST: Record<EntityType, [string, string, string]> = {
  Person: ["People", "/records/Person", "person"],
  Organization: ["Organisations", "/records/Organization", "organisation"],
  Instrument: ["Laws & standards", "/records/Instrument", "law or standard"],
  Asset: ["Images", "/records/Asset", "image"],
};
const LOCALIZED = new Set(["Person", "Asset"]);

export function EntityEditor(p: { type: EntityType; id: string }) {
  const { type, id } = p;
  const qc = useQueryClient();
  const nav = useNavigate();
  const languages = useLanguages();
  const [locale, setLocale] = useState("en");
  const loaded = useQuery({
    queryKey: ["doc", type, id],
    queryFn: async () => {
      const r = await api.record(type, id);
      return { data: editable(r), published: r.published !== null, drafted: r.draft !== null };
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  const [value, setValue] = useState<Json | null>(null);
  useEffect(() => setValue(loaded.data?.data ?? null), [loaded.data]);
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
  const [listLabel, listTo, noun] = LIST[type];

  if (loaded.error) return <Notice tone="error" title={(loaded.error as Error).message} />;
  if (!loaded.data) return <p className="text-sm text-slate-500">Loading…</p>;

  const discard = async () => {
    if (!confirm("Discard the unpublished changes to this record?")) return;
    await saver.flush();
    await api.discardDraft(type, id);
    await qc.invalidateQueries();
    await loaded.refetch();
  };
  const remove = async () => {
    if (
      !confirm(
        `Take this ${noun} off the site at the next publish? Pages that show it stop showing it.`,
      )
    )
      return;
    await saver.flush();
    if (loaded.data.published) await api.saveDraft(type, id, null);
    else await api.discardDraft(type, id);
    await qc.invalidateQueries();
    if (loaded.data.published) await loaded.refetch();
    else nav(listTo);
  };
  const problems = explain(saver.problems[`${type}/${id}`] ?? draft?.problems);
  const title = value
    ? type === "Instrument"
      ? value.title
      : type === "Asset"
        ? value.alt?.en
        : value.name
    : null;

  return (
    <EditLocale.Provider value={{ locale, languages }}>
      <header className="sticky top-0 z-20 -mx-8 -mt-8 mb-6 border-b border-slate-200 bg-slate-50 px-8 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <nav className="flex items-center gap-1.5 text-xs text-slate-500">
              <Link to={listTo} className="hover:text-slate-800">
                {listLabel}
              </Link>
              <span className="text-slate-300">/</span>
              <span className="font-mono">{id}</span>
            </nav>
            <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900">
              {title || "Untitled"}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              {draft ? (
                <DraftBadge kind={draft.kind} />
              ) : (
                <span className="text-xs font-medium text-emerald-700">Published</span>
              )}
              <span className="text-xs text-slate-500">
                Shared by every language and every page that shows it.
              </span>
              <SaveStatus state={saver.state} onRetry={saver.flush} />
            </div>
          </div>
          {LOCALIZED.has(type) && (
            <LanguageMenu value={locale} onChange={setLocale} languages={languages} />
          )}
          <Menu
            items={[
              draft && { label: "Discard unpublished changes", icon: Undo2, onSelect: discard },
              { label: `Delete this ${noun}`, icon: Trash2, danger: true, onSelect: remove },
            ]}
          />
        </div>
      </header>

      {value === null ? (
        <Notice tone="error" title="Marked for deletion">
          It comes off the site at the next publish.{" "}
          <button className="font-medium underline" onClick={discard}>
            Keep it
          </button>
        </Notice>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-4">
            {problems.length > 0 && (
              <Notice tone="warning" title="Saved, but not ready to publish" items={problems} />
            )}
            <Card>
              {type === "Person" && <PersonForm value={value} onChange={edit} />}
              {type === "Organization" && <OrganizationForm value={value} onChange={edit} />}
              {type === "Instrument" && <InstrumentForm value={value} onChange={edit} />}
              {type === "Asset" && <AssetForm value={value} onChange={edit} />}
            </Card>
          </div>
          <UsedBy type={type} id={id} />
        </div>
      )}
    </EditLocale.Provider>
  );
}

type FormProps = { value: Json; onChange: (v: Json) => void };

function PersonForm({ value: v, onChange }: FormProps) {
  const set = (k: string, x: unknown) => onChange(put(v, k, x));
  const people = useRecords("Person");
  const groups: Json[] = v.groups ?? [];
  const known = [
    ...new Set(
      people.rows.flatMap((r) => (r.data?.groups ?? []).map((g: Json) => g.group as string)),
    ),
  ].sort();
  const [newGroup, setNewGroup] = useState("");
  const toggle = (g: string, on: boolean) => {
    if (!on)
      return set(
        "groups",
        groups.filter((x) => x.group !== g),
      );
    // Last in the group, after everyone already in it.
    const order =
      Math.max(
        -1,
        ...people.rows.flatMap((r) =>
          (r.data?.groups ?? [])
            .filter((x: Json) => x.group === g)
            .map((x: Json) => x.order as number),
        ),
      ) + 1;
    set("groups", [...groups, { group: g, order }]);
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-6">
        <div className="w-full sm:w-auto">
          <ImageField value={v.photo} onChange={(x) => set("photo", x)} label="Photo" />
        </div>
      </div>
      <Labeled label="Name" required>
        <input
          className={`${input} text-base`}
          value={v.name ?? ""}
          onChange={(e) => set("name", e.target.value)}
        />
      </Labeled>
      <Labeled label="Role">
        <LocalizedInput
          value={v.role}
          onChange={(x) => set("role", x)}
          label="Role"
          placeholder="e.g. Executive Director, dotPublic"
        />
      </Labeled>
      <Labeled label="Bio">
        <LocalizedInput value={v.bio} onChange={(x) => set("bio", x)} multiline label="Bio" />
      </Labeled>
      <Labeled
        group
        label="Groups"
        hint="Where they're listed on the People page. Change the order there."
      >
        <div className="flex flex-wrap gap-2">
          {[...new Set([...known, ...groups.map((g) => g.group as string)])].map((g) => {
            const on = groups.some((x) => x.group === g);
            return (
              <label
                key={g}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-full px-3 py-1 text-sm ring-1 ring-inset ${on ? "bg-blue-50 text-brand ring-brand/40" : "text-slate-600 ring-slate-300 hover:bg-slate-50"}`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={(e) => toggle(g, e.target.checked)}
                />
                {groupName(g)}
              </label>
            );
          })}
          <form
            className="inline-flex"
            onSubmit={(e) => {
              e.preventDefault();
              const g = slug(newGroup);
              if (g) toggle(g, true);
              setNewGroup("");
            }}
          >
            <input
              className={`${input} h-8 w-40 rounded-full`}
              placeholder="New group…"
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
            />
          </form>
        </div>
      </Labeled>
      <More>
        <Labeled label="ORCID iD" hint="e.g. 0000-0002-1825-0097">
          <input
            className={`${input} w-64 font-mono`}
            value={v.orcid ?? ""}
            onChange={(e) => set("orcid", e.target.value)}
          />
        </Labeled>
        <Labeled group label="Links">
          <LinkList value={v.links} onChange={(x) => set("links", x)} />
        </Labeled>
      </More>
    </div>
  );
}

export const groupName = (g: string) => g.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

function OrganizationForm({ value: v, onChange }: FormProps) {
  const set = (k: string, x: unknown) => onChange(put(v, k, x));
  return (
    <div className="space-y-6">
      <Labeled label="Name" required>
        <input
          className={`${input} text-base`}
          value={v.name ?? ""}
          onChange={(e) => set("name", e.target.value)}
        />
      </Labeled>
      <Labeled label="Description" hint="A few words, e.g. UK-based nonprofit.">
        <input
          className={input}
          value={v.descriptor ?? ""}
          onChange={(e) => set("descriptor", e.target.value)}
        />
      </Labeled>
      <Labeled label="Website">
        <input
          className={input}
          type="url"
          placeholder="https://"
          value={v.url ?? ""}
          onChange={(e) => set("url", e.target.value)}
        />
      </Labeled>
      <ImageField value={v.logo} onChange={(x) => set("logo", x)} label="Logo" />
      <More>
        <Labeled
          label="ROR id"
          hint="Its Research Organization Registry entry, e.g. https://ror.org/02tyrky19"
        >
          <input
            className={`${input} font-mono`}
            value={v.ror ?? ""}
            onChange={(e) => set("ror", e.target.value)}
          />
        </Labeled>
      </More>
    </div>
  );
}

function InstrumentForm({ value: v, onChange }: FormProps) {
  const set = (k: string, x: unknown) => onChange(put(v, k, x));
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
        <Labeled label="Issued by" required hint="e.g. EU, W3C, ISO">
          <input
            className={input}
            value={v.issuer ?? ""}
            onChange={(e) => set("issuer", e.target.value)}
          />
        </Labeled>
        <Labeled label="Title" required>
          <input
            className={input}
            value={v.title ?? ""}
            onChange={(e) => set("title", e.target.value)}
          />
        </Labeled>
      </div>
      <Labeled label="Web address">
        <input
          className={input}
          type="url"
          placeholder="https://"
          value={v.url ?? ""}
          onChange={(e) => set("url", e.target.value)}
        />
      </Labeled>
      <Labeled label="Note" hint="Shown after it in brackets, e.g. proposed.">
        <input
          className={`${input} w-64`}
          value={v.note ?? ""}
          onChange={(e) => set("note", e.target.value)}
        />
      </Labeled>
    </div>
  );
}

function AssetForm({ value: v, onChange }: FormProps) {
  const set = (k: string, x: unknown) => onChange(put(v, k, x));
  const hash = assetHash(v.file);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        {hash ? (
          <img
            src={`/media/${hash}/640.webp`}
            alt=""
            className="max-h-72 rounded-lg border border-slate-200 bg-slate-50 object-contain"
          />
        ) : (
          <Thumb asset={v} className="h-40 w-60 rounded-lg" />
        )}
        <div className="space-y-1 text-xs text-slate-500">
          <p>
            {v.mediaType}
            {v.width ? ` · ${v.width} × ${v.height}` : ""}
            {v.bytes ? ` · ${Math.round(v.bytes / 1024)} KB` : ""}
          </p>
          {v.path && <p className="font-mono">Was {v.path}</p>}
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-brand hover:underline">
            <Upload className="size-3.5" /> {busy ? "Uploading…" : "Replace the file"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setBusy(true);
                try {
                  const up = await api.upload(f);
                  onChange({
                    ...v,
                    file: up.file,
                    mediaType: up.mediaType,
                    bytes: up.bytes,
                    ...(up.width ? { width: up.width, height: up.height } : {}),
                  });
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
        </div>
      </div>
      <Labeled
        label="Description (alt text)"
        required
        hint="What it shows that matters, for people who can't see it."
      >
        <LocalizedInput value={v.alt} onChange={(x) => set("alt", x)} multiline label="Alt text" />
      </Labeled>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={!!v.decorative}
          onChange={(e) => set("decorative", e.target.checked || undefined)}
        />
        It's decorative: screen readers skip it
      </label>
      <Labeled label="Credit" hint="Who made it, if it should say.">
        <input
          className={input}
          value={v.credit ?? ""}
          onChange={(e) => set("credit", e.target.value)}
        />
      </Labeled>
    </div>
  );
}

function More(p: { children: ReactNode }) {
  return (
    <details className="group rounded-lg border border-slate-200">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900">
        <ChevronRight className="size-4 transition group-open:rotate-90" /> More
      </summary>
      <div className="space-y-5 border-t border-slate-100 px-4 py-4">{p.children}</div>
    </details>
  );
}

/** The pages and records that show this one. */
function UsedBy(p: { type: EntityType; id: string }) {
  const sections = useRecords("Section");
  const standards = useRecords("Standard");
  const news = useRecords("NewsItem");
  const people = useRecords("Person");
  const orgs = useRecords("Organization");
  const uses: { label: string; to: string; note?: string }[] = [];
  const page = (sid: string, page: string) =>
    `/records/Page/${encodeURIComponent(page)}?section=${encodeURIComponent(sid)}`;
  if (p.type === "Person")
    for (const s of sections.rows)
      if (s.data?.people?.entries?.some((e: Json) => e.person === p.id))
        uses.push({
          label: `${s.data.heading || "A section"}`,
          to: page(s.id, s.data.page),
          note: `${s.data.page}`,
        });
  for (const n of news.rows)
    if (n.data?.author?.person === p.id || n.data?.hero === p.id || n.data?.author?.photo === p.id)
      uses.push({
        label: n.label,
        to: `/records/NewsItem/${encodeURIComponent(n.id)}`,
        note: n.locale ?? undefined,
      });
  if (p.type === "Instrument" || p.type === "Organization")
    for (const s of standards.rows)
      if (
        s.data?.instruments?.includes(p.id) ||
        s.data?.organisations?.some((o: Json) => o.organization === p.id)
      )
        uses.push({
          label: s.label,
          to: `/records/Standard/${encodeURIComponent(s.id)}`,
          note: s.locale ?? undefined,
        });
  if (p.type === "Asset") {
    for (const r of people.rows)
      if (r.data?.photo === p.id)
        uses.push({
          label: r.label,
          to: `/records/Person/${encodeURIComponent(r.id)}`,
          note: "photo",
        });
    for (const r of orgs.rows)
      if (r.data?.logo === p.id)
        uses.push({
          label: r.label,
          to: `/records/Organization/${encodeURIComponent(r.id)}`,
          note: "logo",
        });
  }
  return (
    <aside>
      <Card title="Shown on">
        {uses.length ? (
          <ul className="-my-1 space-y-1 text-sm">
            {uses.map((u) => (
              <li key={u.to} className="flex items-baseline gap-2">
                <Link to={u.to} className="min-w-0 flex-1 truncate text-slate-800 hover:text-brand">
                  {u.label}
                </Link>
                {u.note && <span className="shrink-0 text-xs text-slate-400">{u.note}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Nothing shows it yet.</p>
        )}
      </Card>
    </aside>
  );
}

/** A new person, organisation or law: its name, and the id that comes from it. */
export function NewEntity(p: { type: EntityType }) {
  const [listLabel, listTo, noun] = LIST[p.type];
  const nav = useNavigate();
  const qc = useQueryClient();
  const existing = useRecords(p.type);
  const [name, setName] = useState("");
  const [issuer, setIssuer] = useState("");
  const [id, setId] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const auto = slug(p.type === "Instrument" ? `${issuer} ${name}` : name);
  const finalId = touched ? id : auto;
  const taken = existing.byId.has(finalId);
  const create = async (data: Json, newId: string) => {
    try {
      await api.saveDrafts([{ type: p.type, id: newId, data }]);
      await qc.invalidateQueries();
      nav(`/records/${p.type}/${encodeURIComponent(newId)}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  if (p.type === "Asset")
    return (
      <div className="max-w-xl">
        <Crumb label={listLabel} to={listTo} />
        <h1 className="mb-4 text-2xl font-semibold tracking-tight text-slate-900">Add an image</h1>
        <Card>
          <UploadImage
            existing={existing.byId}
            onCreated={(newId) => {
              void qc.invalidateQueries();
              nav(`/records/Asset/${encodeURIComponent(newId)}`, { replace: true });
            }}
          />
        </Card>
      </div>
    );
  return (
    <div className="max-w-xl">
      <Crumb label={listLabel} to={listTo} />
      <h1 className="mb-4 text-2xl font-semibold tracking-tight text-slate-900">New {noun}</h1>
      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void create(p.type === "Instrument" ? { issuer, title: name } : { name }, finalId);
          }}
        >
          {p.type === "Instrument" && (
            <Labeled label="Issued by" required>
              <input
                autoFocus
                className={input}
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
              />
            </Labeled>
          )}
          <Labeled label={p.type === "Instrument" ? "Title" : "Name"} required>
            <input
              autoFocus={p.type !== "Instrument"}
              className={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Labeled>
          <Labeled label="Id" hint="Permanent: how other records and Underlay refer to it.">
            <input
              className={`${input} font-mono`}
              value={finalId}
              onChange={(e) => (setTouched(true), setId(slug(e.target.value)))}
            />
          </Labeled>
          {taken && (
            <Notice tone="warning" title={`There's already a ${noun} with the id ${finalId}.`} />
          )}
          {error && <Notice tone="error" title={error} />}
          <Button type="submit" variant="primary" disabled={!name.trim() || !finalId || taken}>
            Create
          </Button>
        </form>
      </Card>
    </div>
  );
}

export function Crumb(p: { label: string; to: string }) {
  return (
    <nav className="mb-1 text-sm text-slate-500">
      <Link to={p.to} className="hover:text-slate-800">
        {p.label}
      </Link>
    </nav>
  );
}
