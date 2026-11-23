// What each kind of document looks like in the editor: its text in reading order, edited in
// place, and its settings (address, layout, links, translation, provenance) in a panel.

import {
  ExternalLink,
  ImagePlus,
  Languages as LanguagesIcon,
  Pencil,
  Plus,
  Upload,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api, type Json, type RecordRow } from "./api.ts";
import {
  AutoText,
  Choice,
  Labeled,
  LinkList,
  RecordPicker,
  RemoveButton,
  SheetSection,
  Sortable,
  Thumb,
  useRecords,
} from "./controls.tsx";
import { slug } from "./docs.ts";
import { markdownToHtml, RichText } from "./rich-text.tsx";
import { Button, input, Notice } from "./ui.tsx";

type Edit = (next: Json) => void;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
/** Set a field, dropping it when emptied, so records only say what's set. */
export const put = (obj: Json, key: string, v: unknown): Json => {
  const next = { ...obj };
  if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) delete next[key];
  else next[key] = v;
  return next;
};

// ── Typography of the document column ────────────────────────────────────────────

export const TITLE =
  "font-sans text-[2rem] leading-tight font-semibold tracking-tight text-cerulean placeholder:text-cerulean/40";
export const LEDE = "font-body text-lg leading-relaxed text-slate-600 placeholder:text-slate-400";
const H1 =
  "font-sans text-[1.6rem] leading-snug font-semibold tracking-tight text-cerulean placeholder:text-slate-300";
const H2 =
  "font-sans text-[1.3rem] leading-snug font-bold text-cerulean placeholder:text-slate-300";
const H3 =
  "font-sans text-[1.1rem] leading-snug font-bold text-cerulean placeholder:text-slate-300";
const BLOCK_LABEL = "mb-2 font-sans text-xs font-semibold tracking-wide text-slate-400 uppercase";

/** The English a translation is made from, shown above the text being translated. */
export function English(p: { text?: string | undefined; markdown?: boolean }) {
  const long = (p.text?.length ?? 0) > 600;
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-2 font-body text-sm text-slate-600">
      <span className="mb-0.5 flex items-center gap-1 font-sans text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
        <LanguagesIcon className="size-3" /> English
        {long && (
          <button
            type="button"
            className="ml-auto font-medium tracking-normal text-brand normal-case hover:underline"
            onClick={() => setOpen(!open)}
          >
            {open ? "Show less" : "Show all"}
          </button>
        )}
      </span>
      {!p.text ? (
        <span className="text-slate-400">—</span>
      ) : p.markdown ? (
        <div
          className={cx(
            "rich [&_p]:mb-1.5 [&>:last-child]:mb-0",
            long &&
              !open &&
              "max-h-24 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]",
          )}
          dangerouslySetInnerHTML={{ __html: markdownToHtml(p.text) }}
        />
      ) : (
        p.text
      )}
    </div>
  );
}

// ── Pages ────────────────────────────────────────────────────────────────────────

export type SectionState = { id: string; data: Json | null };

export function SectionBlock(p: {
  section: Json;
  onChange: Edit;
  english?: Json | null;
  showEnglish: boolean;
  locale: string;
  problems: string[];
  highlight?: boolean;
  handle: ReactNode;
  menu: ReactNode;
}) {
  const s = p.section;
  const set = (k: string, v: unknown) => p.onChange(put(s, k, v));
  return (
    <section
      className={cx(
        "group/section relative -mx-4 rounded-lg px-4 py-4 transition-colors",
        p.highlight ? "bg-amber-50/70" : "hover:bg-slate-50/70",
      )}
    >
      <div className="absolute top-4 -left-9 flex flex-col opacity-0 transition group-focus-within/section:opacity-100 group-hover/section:opacity-100">
        {p.handle}
      </div>
      <div className="absolute top-3 right-2 opacity-0 transition group-focus-within/section:opacity-100 group-hover/section:opacity-100">
        {p.menu}
      </div>
      {p.showEnglish && p.english?.heading && <English text={p.english.heading} />}
      <AutoText
        className={cx(s.level === 2 ? H2 : H1, "pr-10")}
        value={s.heading}
        placeholder="Heading (optional)"
        aria-label="Section heading"
        lang={p.locale}
        onChange={(v) => set("heading", v || undefined)}
      />
      <div className="mt-3">
        {p.showEnglish && p.english?.body && <English text={p.english.body} markdown />}
        <RichText
          value={s.body}
          onChange={(v) => set("body", v)}
          placeholder="Write here…"
          lang={p.locale}
          label="Section text"
        />
      </div>
      {s.people && (
        <div className="mt-4">
          <PeopleBlock value={s.people} onChange={(v) => set("people", v)} locale={p.locale} />
        </div>
      )}
      {s.bodyAfter !== undefined && (
        <div className="mt-4">
          <p className={BLOCK_LABEL}>After the people</p>
          {p.showEnglish && p.english?.bodyAfter && <English text={p.english.bodyAfter} markdown />}
          <RichText
            value={s.bodyAfter}
            onChange={(v) => p.onChange({ ...s, bodyAfter: v ?? "" })}
            placeholder="Text after the list of people…"
            lang={p.locale}
          />
        </div>
      )}
      {p.problems.length > 0 && (
        <p className="mt-3 font-sans text-xs text-amber-800">{p.problems.join(" ")}</p>
      )}
    </section>
  );
}

/** The people in a section, as cards or a list, in the order shown. */
function PeopleBlock(p: { value: Json; onChange: Edit; locale: string }) {
  const people = useRecords("Person");
  const assets = useRecords("Asset");
  const entries: Json[] = p.value.entries ?? [];
  const [editing, setEditing] = useState<number | null>(null);
  const setEntries = (next: Json[]) => p.onChange({ ...p.value, entries: next });
  return (
    <div className="rounded-lg border border-slate-200 bg-white font-sans">
      <div className="flex items-center gap-3 border-b border-slate-100 px-3 py-2">
        <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
          People · {entries.length}
        </span>
        <div
          className="ml-auto flex rounded-md bg-slate-100 p-0.5 text-xs"
          role="radiogroup"
          aria-label="Shown as"
        >
          {(["cards", "list"] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={p.value.display === d}
              className={cx(
                "rounded px-2 py-0.5 font-medium",
                p.value.display === d ? "bg-white text-slate-900 shadow-sm" : "text-slate-500",
              )}
              onClick={() => p.onChange({ ...p.value, display: d })}
            >
              {d === "cards" ? "Cards" : "List"}
            </button>
          ))}
        </div>
      </div>
      <Sortable
        items={entries}
        keyOf={(e, i) => `${e.person}-${i}`}
        onReorder={setEntries}
        className="divide-y divide-slate-100"
        render={(e, i, handle) => {
          const person = people.byId.get(e.person)?.data;
          const role = e.role ?? person?.role?.[p.locale] ?? person?.role?.en;
          return (
            <div className="px-2 py-1.5">
              <div className="flex items-center gap-2">
                {handle}
                <Thumb
                  asset={assets.byId.get(person?.photo)?.data}
                  className="size-8 rounded-full"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {e.name ?? person?.name ?? e.person}
                  </p>
                  {role && <p className="truncate text-xs text-slate-500">{role}</p>}
                </div>
                <button
                  type="button"
                  className="inline-flex size-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="Change how they're named here"
                  aria-label="Change how they're named here"
                  aria-expanded={editing === i}
                  onClick={() => setEditing(editing === i ? null : i)}
                >
                  <Pencil className="size-3.5" />
                </button>
                <Link
                  to={`/records/Person/${encodeURIComponent(e.person)}`}
                  className="inline-flex size-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  title="Open their record"
                  aria-label="Open their record"
                >
                  <ExternalLink className="size-3.5" />
                </Link>
                <RemoveButton
                  label="Take off this list"
                  onClick={() => setEntries(entries.filter((_, j) => j !== i))}
                />
              </div>
              {editing === i && (
                <div className="mt-2 mb-1 ml-9 grid gap-2 sm:grid-cols-2">
                  <Labeled label="Name here" hint="e.g. with a title. Empty: their name.">
                    <input
                      className={input}
                      value={e.name ?? ""}
                      placeholder={person?.name}
                      onChange={(ev) =>
                        setEntries(
                          entries.map((x, j) => (j === i ? put(x, "name", ev.target.value) : x)),
                        )
                      }
                    />
                  </Labeled>
                  <Labeled label="Role here" hint="Empty: their role.">
                    <input
                      className={input}
                      value={e.role ?? ""}
                      placeholder={person?.role?.[p.locale] ?? person?.role?.en}
                      onChange={(ev) =>
                        setEntries(
                          entries.map((x, j) => (j === i ? put(x, "role", ev.target.value) : x)),
                        )
                      }
                    />
                  </Labeled>
                </div>
              )}
            </div>
          );
        }}
      />
      <div className="border-t border-slate-100 px-2 py-1.5">
        <RecordPicker
          type="Person"
          addLabel="Add person"
          exclude={entries.map((e) => e.person)}
          onChange={(id) => id && setEntries([...entries, { person: id }])}
          render={(r) => <PersonOption row={r} assets={assets.byId} />}
        />
      </div>
    </div>
  );
}

function PersonOption(p: { row: RecordRow; assets: Map<string, RecordRow> }) {
  return (
    <span className="flex items-center gap-2">
      <Thumb asset={p.assets.get(p.row.data?.photo)?.data} className="size-6 rounded-full" />
      <span className="truncate">{p.row.label}</span>
      <span className="truncate text-xs text-slate-400">{p.row.data?.role?.en}</span>
    </span>
  );
}

export function PageSettings(p: { doc: Json; onDoc: Edit }) {
  const d = p.doc;
  const set = (k: string, v: unknown) => p.onDoc(put(d, k, v));
  const sidebar: Json = d.sidebar ?? {};
  return (
    <>
      <SheetSection title="Address and description">
        <Labeled
          label="Address"
          hint="Without the language: the Irish and Spanish pages add /ga or /es."
        >
          <input
            className={`${input} font-mono`}
            value={d.route ?? ""}
            onChange={(e) => set("route", e.target.value)}
          />
        </Labeled>
        <Labeled label="Description" hint="For search engines and link previews.">
          <textarea
            className={input}
            rows={3}
            value={d.description ?? ""}
            onChange={(e) => set("description", e.target.value)}
          />
        </Labeled>
      </SheetSection>
      <SheetSection title="Layout">
        <Choice
          label="Layout"
          value={d.layout}
          onChange={(v) => set("layout", v)}
          options={[
            { value: "sidebar", label: "With sidebar", hint: "Text, with boxes beside it" },
            { value: "plain", label: "Plain", hint: "One column of text" },
            { value: "wide", label: "Wide", hint: "A wider column" },
          ]}
        />
        {d.layout === "sidebar" && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-900">In the sidebar</p>
            {(
              [
                ["donate", "Donate"],
                ["about", "About dotPublic"],
                ["latestNews", "Latest news"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="rounded border-slate-300 text-brand"
                  checked={!!sidebar[k]}
                  onChange={(e) => {
                    const next = put(sidebar, k, e.target.checked || undefined);
                    set("sidebar", Object.keys(next).length ? next : undefined);
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        )}
      </SheetSection>
      <SheetSection title="Links">
        <Labeled
          group
          label="Breadcrumb"
          hint="The trail above the title, from the home page down."
        >
          <LinkList value={d.breadcrumb} onChange={(v) => set("breadcrumb", v)} />
        </Labeled>
        <Labeled group label="Related" hint="Shown after the text.">
          <LinkList value={d.related} onChange={(v) => set("related", v)} />
        </Labeled>
      </SheetSection>
    </>
  );
}

// ── Standards ────────────────────────────────────────────────────────────────────

export function StandardBody(p: {
  doc: Json;
  onDoc: Edit;
  english?: Json | null;
  showEnglish: boolean;
  locale: string;
}) {
  const d = p.doc;
  const en = p.showEnglish ? p.english : null;
  const set = (k: string, v: unknown) => p.onDoc(put(d, k, v));
  const instruments = useRecords("Instrument");
  const orgs = useRecords("Organization");
  const reqs: string[] = d.requirements ?? [];
  const cited: string[] = d.instruments ?? [];
  const working: Json[] = d.organisations ?? [];
  return (
    <div className="space-y-10">
      <div>
        {en?.body && <English text={en.body} markdown />}
        <RichText
          value={d.body}
          onChange={(v) => set("body", v)}
          placeholder="What this standard is about…"
          lang={p.locale}
          label="Text"
        />
      </div>

      <div>
        {en?.requirementsHeading && <English text={en.requirementsHeading} />}
        <AutoText
          className={H2}
          value={d.requirementsHeading}
          placeholder="Requirements"
          aria-label="Requirements heading"
          onChange={(v) => set("requirementsHeading", v)}
        />
        <div className="mt-2">
          {en?.requirementsIntro && <English text={en.requirementsIntro} markdown />}
          <RichText
            value={d.requirementsIntro}
            onChange={(v) => set("requirementsIntro", v)}
            placeholder="An introduction to the requirements (optional)"
            lang={p.locale}
          />
        </div>
        <Sortable
          as="ol"
          items={reqs}
          keyOf={(_, i) => String(i)}
          onReorder={(v) => set("requirements", v)}
          className="mt-3 space-y-1"
          render={(r, i, handle) => (
            <div className="group/req flex items-start gap-2">
              <span className="opacity-0 group-hover/req:opacity-100">{handle}</span>
              <span className="w-6 pt-0.5 font-body text-slate-500">{i + 1}.</span>
              <div className="min-w-0 flex-1">
                {en?.requirements?.[i] && <English text={en.requirements[i]} markdown />}
                <RichText
                  value={r}
                  onChange={(v) =>
                    set(
                      "requirements",
                      reqs.map((x, j) => (j === i ? (v ?? "") : x)),
                    )
                  }
                  placeholder="A requirement…"
                  lang={p.locale}
                  label={`Requirement ${i + 1}`}
                />
              </div>
              <span className="opacity-0 group-hover/req:opacity-100">
                <RemoveButton
                  onClick={() =>
                    set(
                      "requirements",
                      reqs.filter((_, j) => j !== i),
                    )
                  }
                />
              </span>
            </div>
          )}
        />
        <AddButton onClick={() => set("requirements", [...reqs, ""])}>Add requirement</AddButton>
      </div>

      <div>
        {en?.instrumentsHeading && <English text={en.instrumentsHeading} />}
        <AutoText
          className={H2}
          value={d.instrumentsHeading}
          placeholder="Standards, regulations and laws"
          aria-label="Laws and standards heading"
          onChange={(v) => set("instrumentsHeading", v)}
        />
        <InstrumentList
          ids={cited}
          byId={instruments.byId}
          onChange={(v) => set("instruments", v)}
        />
        <Groups
          groups={d.instrumentGroups ?? []}
          listKey="instruments"
          onChange={(v) => set("instrumentGroups", v)}
          render={(ids, onChange) => (
            <InstrumentList ids={ids} byId={instruments.byId} onChange={onChange} />
          )}
        />
      </div>

      <div>
        {en?.organisationsHeading && <English text={en.organisationsHeading} />}
        <AutoText
          className={H2}
          value={d.organisationsHeading}
          placeholder="Organisations working in this area"
          aria-label="Organisations heading"
          onChange={(v) => set("organisationsHeading", v)}
        />
        <OrganisationList
          entries={working}
          byId={orgs.byId}
          onChange={(v) => set("organisations", v)}
        />
        <Groups
          groups={d.organisationGroups ?? []}
          listKey="organisations"
          onChange={(v) => set("organisationGroups", v)}
          render={(entries, onChange) => (
            <OrganisationList entries={entries} byId={orgs.byId} onChange={onChange} />
          )}
        />
      </div>
    </div>
  );
}

/** Further lists under a section, each with its own subheading. */
function Groups(p: {
  groups: Json[];
  listKey: string;
  onChange: (v: Json[]) => void;
  render: (items: any[], onChange: (v: any[]) => void) => ReactNode;
}) {
  const { groups, listKey } = p;
  const update = (i: number, v: Json) => p.onChange(groups.map((g, j) => (j === i ? v : g)));
  return (
    <>
      {groups.map((g, i) => (
        <div key={i} className="mt-6">
          <div className="flex items-center gap-2">
            <AutoText
              className={H3}
              value={g.heading}
              placeholder="Subheading"
              aria-label="Subheading"
              onChange={(v) => update(i, { ...g, heading: v })}
            />
            <RemoveButton
              label="Remove this subheading and its list"
              onClick={() => p.onChange(groups.filter((_, j) => j !== i))}
            />
          </div>
          {p.render(g[listKey] ?? [], (v) => update(i, { ...g, [listKey]: v }))}
        </div>
      ))}
      <AddButton onClick={() => p.onChange([...groups, { heading: "", [listKey]: [] }])}>
        Add a list under a subheading
      </AddButton>
    </>
  );
}

function InstrumentList(p: {
  ids: string[];
  byId: Map<string, { data?: Json }>;
  onChange: (v: string[]) => void;
}) {
  const cited = p.ids;
  return (
    <>
      <Sortable
        items={cited}
        keyOf={(id) => id}
        onReorder={p.onChange}
        className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 font-sans"
        render={(id, i, handle) => {
          const it = p.byId.get(id)?.data;
          return (
            <div className="flex items-center gap-2 px-2 py-1.5">
              {handle}
              <div className="min-w-0 flex-1 text-sm">
                <span className="font-medium text-slate-900">{it?.issuer ?? id}</span>
                {it && <span className="text-slate-600"> | {it.title}</span>}
                {it?.note && <span className="text-slate-400"> ({it.note})</span>}
              </div>
              <Link
                to={`/records/Instrument/${encodeURIComponent(id)}`}
                className="inline-flex size-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Edit it (for every standard that cites it)"
                aria-label="Edit it"
              >
                <Pencil className="size-3.5" />
              </Link>
              <RemoveButton
                label="Take off this list"
                onClick={() => p.onChange(cited.filter((_, j) => j !== i))}
              />
            </div>
          );
        }}
      />
      <div className="mt-1.5 flex items-center gap-3 font-sans">
        <RecordPicker
          type="Instrument"
          addLabel="Add law or standard"
          exclude={cited}
          onChange={(id) => id && p.onChange([...cited, id])}
        />
        <Link to="/records/Instrument/new" className="text-xs text-slate-500 hover:text-brand">
          Not listed? Create it
        </Link>
      </div>
    </>
  );
}

function OrganisationList(p: {
  entries: Json[];
  byId: Map<string, { data?: Json }>;
  onChange: (v: Json[]) => void;
}) {
  const working = p.entries;
  return (
    <>
      <Sortable
        items={working}
        keyOf={(o, i) => `${o.organization}-${i}`}
        onReorder={p.onChange}
        className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 font-sans"
        render={(o, i, handle) => (
          <OrganisationRow
            entry={o}
            org={p.byId.get(o.organization)?.data}
            handle={handle}
            onChange={(v) => p.onChange(working.map((x, j) => (j === i ? v : x)))}
            onRemove={() => p.onChange(working.filter((_, j) => j !== i))}
          />
        )}
      />
      <div className="mt-1.5 flex items-center gap-3 font-sans">
        <RecordPicker
          type="Organization"
          addLabel="Add organisation"
          exclude={working.map((o) => o.organization)}
          onChange={(id) => id && p.onChange([...working, { organization: id }])}
        />
        <Link to="/records/Organization/new" className="text-xs text-slate-500 hover:text-brand">
          Not listed? Create it
        </Link>
      </div>
    </>
  );
}

function OrganisationRow(p: {
  entry: Json;
  org: Json | undefined;
  handle: ReactNode;
  onChange: Edit;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const e = p.entry;
  return (
    <div className="px-2 py-1.5">
      <div className="flex items-center gap-2">
        {p.handle}
        <div className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-slate-900">{p.org?.name ?? e.organization}</span>
          {(e.descriptor ?? p.org?.descriptor) && (
            <span className="text-slate-500"> · {e.descriptor ?? p.org?.descriptor}</span>
          )}
          {e.label && <p className="truncate text-xs text-slate-500">Shown as: {e.label}</p>}
        </div>
        <button
          type="button"
          className="inline-flex size-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          title="Change how it's shown here"
          aria-label="Change how it's shown here"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Pencil className="size-3.5" />
        </button>
        <RemoveButton label="Take off this list" onClick={p.onRemove} />
      </div>
      {open && (
        <div className="mt-2 mb-1 ml-9 space-y-2">
          <Labeled
            label="Shown as"
            hint="When it's more than the name, e.g. “X and its Y project”. Empty: the name."
          >
            <RichText
              single
              look="field"
              value={e.label}
              onChange={(v) => p.onChange(put(e, "label", v))}
              placeholder={p.org?.name}
            />
          </Labeled>
          <Labeled label="Description here" hint="Empty: its usual description.">
            <input
              className={input}
              value={e.descriptor ?? ""}
              placeholder={p.org?.descriptor}
              onChange={(ev) => p.onChange(put(e, "descriptor", ev.target.value))}
            />
          </Labeled>
        </div>
      )}
    </div>
  );
}

export function StandardSettings(p: { doc: Json; onDoc: Edit }) {
  const d = p.doc;
  const set = (k: string, v: unknown) => p.onDoc(put(d, k, v));
  return (
    <>
      <SheetSection title="Address and order">
        <Labeled label="Address" hint={`/standards/${d.slug ?? "…"}/`}>
          <input
            className={`${input} font-mono`}
            value={d.slug ?? ""}
            onChange={(e) => set("slug", slug(e.target.value))}
          />
        </Labeled>
        <Labeled label="Position" hint="Where it comes in the list of standards: 0 first.">
          <input
            type="number"
            min={0}
            className={`${input} w-28`}
            value={d.order ?? 0}
            onChange={(e) => set("order", Number(e.target.value))}
          />
        </Labeled>
      </SheetSection>
      <SheetSection title="Links">
        <Labeled group label="Related">
          <LinkList value={d.related} onChange={(v) => set("related", v)} />
        </Labeled>
      </SheetSection>
    </>
  );
}

// ── News ─────────────────────────────────────────────────────────────────────────

export function NewsHead(p: { doc: Json; onDoc: Edit }) {
  return (
    <div className="mb-6 font-sans">
      <ImageField
        value={p.doc.hero}
        onChange={(v) => p.onDoc(put(p.doc, "hero", v))}
        label="Image at the top"
      />
    </div>
  );
}

export function NewsBody(p: {
  doc: Json;
  onDoc: Edit;
  english?: Json | null;
  showEnglish: boolean;
  locale: string;
}) {
  const d = p.doc;
  const en = p.showEnglish ? p.english : null;
  const set = (k: string, v: unknown) => p.onDoc(put(d, k, v));
  const author: Json = d.author ?? {};
  const setAuthor = (k: string, v: unknown) => {
    const next = put(author, k, v);
    set("author", Object.keys(next).length ? next : undefined);
  };
  return (
    <div className="space-y-8">
      <div className="rounded-lg border border-slate-200 p-3 font-sans">
        <p className={BLOCK_LABEL}>By</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <RecordPicker
            type="Person"
            value={author.person}
            onChange={(v) => setAuthor("person", v)}
            placeholder="Someone in People…"
            clearable
          />
          {!author.person && (
            <input
              className={input}
              value={author.name ?? ""}
              placeholder="…or their name"
              onChange={(e) => setAuthor("name", e.target.value)}
            />
          )}
        </div>
        {!author.person && author.name && (
          <input
            className={`${input} mt-2`}
            value={author.bio ?? ""}
            placeholder="A line about them (optional)"
            onChange={(e) => setAuthor("bio", e.target.value)}
          />
        )}
      </div>
      <div>
        {en?.body && <English text={en.body} markdown />}
        <RichText
          value={d.body}
          onChange={(v) => set("body", v)}
          placeholder="Write the story…"
          lang={p.locale}
          label="Text"
        />
      </div>
      <div>
        <p className={BLOCK_LABEL}>Notes for editors</p>
        {en?.boilerplate && <English text={en.boilerplate} markdown />}
        <RichText
          value={d.boilerplate}
          onChange={(v) => set("boilerplate", v)}
          placeholder="Contact details and background for the press (optional)"
          lang={p.locale}
        />
      </div>
    </div>
  );
}

export function NewsSettings(p: { doc: Json; onDoc: Edit }) {
  const d = p.doc;
  const set = (k: string, v: unknown) => p.onDoc(put(d, k, v));
  const [tags, setTags] = useState((d.tags ?? []).join(", "));
  return (
    <>
      <SheetSection title="Where it's listed">
        <Labeled label="Address" hint={`/news/${d.slug ?? "…"}/`}>
          <input
            className={`${input} font-mono`}
            value={d.slug ?? ""}
            onChange={(e) => set("slug", e.target.value)}
          />
        </Labeled>
        <Choice
          label="Category"
          value={d.category}
          onChange={(v) => set("category", v)}
          options={[
            { value: "news", label: "News" },
            { value: "voices", label: "Voices" },
          ]}
        />
        <Labeled label="Date">
          <input
            type="date"
            className={`${input} w-48`}
            value={d.date ?? ""}
            onChange={(e) => set("date", e.target.value)}
          />
        </Labeled>
        <Labeled label="Summary" hint="Shown in lists of news, and in link previews.">
          <textarea
            className={input}
            rows={3}
            value={d.summary ?? ""}
            onChange={(e) => set("summary", e.target.value)}
          />
        </Labeled>
        <Labeled label="Tags" hint="Separated by commas.">
          <input
            className={input}
            value={tags}
            onChange={(e) => {
              setTags(e.target.value);
              set(
                "tags",
                e.target.value
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
              );
            }}
          />
        </Labeled>
      </SheetSection>
    </>
  );
}

// ── Images ───────────────────────────────────────────────────────────────────────

/** An image chosen from Images, or uploaded here with its alt text. */
export function ImageField(p: {
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  label: string;
}) {
  const assets = useRecords("Asset");
  const current = p.value ? assets.byId.get(p.value) : undefined;
  return (
    <div className="flex items-start gap-4">
      <Thumb asset={current?.data} className="h-24 w-36 rounded-lg" />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium text-slate-900">{p.label}</p>
        {current && <p className="truncate text-xs text-slate-500">{current.data?.alt?.en}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <RecordPicker
            type="Asset"
            addLabel={current ? "Choose another" : "Choose an image"}
            onChange={(id) => id && p.onChange(id)}
            render={(r) => (
              <span className="flex items-center gap-2">
                <Thumb asset={r.data} className="size-10" />
                <span className="truncate">{r.label}</span>
              </span>
            )}
          />
          <UploadImage onCreated={p.onChange} existing={assets.byId} />
          {current && (
            <button
              type="button"
              className="text-sm text-slate-500 hover:text-red-700"
              onClick={() => p.onChange(undefined)}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function UploadImage(p: {
  onCreated: (id: string) => void;
  existing: Map<string, RecordRow>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [decorative, setDecorative] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const up = await api.upload(file);
      const ext = file.name.includes(".")
        ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()
        : "";
      const base = slug(file.name.replace(/\.[^.]+$/, "")) || "image";
      let id = ext ? `${base}.${ext}` : base;
      for (let n = 2; p.existing.has(id); n++) id = ext ? `${base}-${n}.${ext}` : `${base}-${n}`;
      await api.saveDrafts([
        {
          type: "Asset",
          id,
          data: {
            file: up.file,
            mediaType: up.mediaType,
            bytes: up.bytes,
            ...(up.width ? { width: up.width, height: up.height } : {}),
            alt: { en: alt || (decorative ? "Decorative" : "") },
            ...(decorative ? { decorative: true } : {}),
          },
        },
      ]);
      p.onCreated(id);
      setFile(null);
      setAlt("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!file)
    return (
      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-brand hover:bg-blue-50">
        <Upload className="size-4" /> Upload
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
    );
  return (
    <div className="w-full space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-sm text-slate-700">
        <ImagePlus className="mr-1 inline size-4" /> {file.name}
      </p>
      <Labeled
        label="Describe the image"
        hint="For people who can't see it: what it shows that matters here."
      >
        <input
          className={input}
          value={alt}
          disabled={decorative}
          onChange={(e) => setAlt(e.target.value)}
        />
      </Labeled>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={decorative}
          onChange={(e) => setDecorative(e.target.checked)}
        />
        It's decorative: it adds nothing to the text
      </label>
      {error && <Notice tone="error" title={error} />}
      <div className="flex gap-2">
        <Button variant="primary" busy={busy} disabled={!alt && !decorative} onClick={create}>
          Add image
        </Button>
        <Button variant="ghost" onClick={() => setFile(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

// ── Every document ───────────────────────────────────────────────────────────────

const TASKS = ["writing", "translation", "review", "images", "code"];

/** How a document relates to its English original, and what it says about how it was made. */
export function AboutThisVersion(p: { type: string; doc: Json; onDoc: Edit }) {
  const d = p.doc;
  const prov: Json = d.provenance ?? {};
  const collab: Json[] = prov.collaboration ?? [];
  const setCollab = (next: Json[]) =>
    p.onDoc({ ...d, provenance: put(prov, "collaboration", next) });
  return (
    <>
      {d.translationOf && (
        <SheetSection title="Translation">
          <p className="text-sm text-slate-600">
            Translated from{" "}
            <Link
              className="font-medium text-brand hover:underline"
              to={`/records/${p.type}/${encodeURIComponent(d.translationOf)}`}
            >
              {d.translationOf}
            </Link>
            .
          </p>
          <Choice
            label="Is it up to date?"
            value={d.translationStatus ?? "current"}
            onChange={(v) => p.onDoc({ ...d, translationStatus: v })}
            options={[
              { value: "current", label: "Up to date", hint: "Says what the English says" },
              {
                value: "outdated",
                label: "Out of date",
                hint: "Pages say a newer English version exists",
              },
            ]}
          />
        </SheetSection>
      )}
      <SheetSection
        title="How it was made"
        description="Shown on the page. Say what people did and what AI did; saying nothing isn't the same as saying no AI was used."
      >
        {collab.map((c, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              className={input}
              list="collab-tasks"
              value={c.task}
              placeholder="e.g. translation"
              aria-label="Task"
              onChange={(e) =>
                setCollab(collab.map((x, j) => (j === i ? { ...x, task: e.target.value } : x)))
              }
            />
            <select
              className={`${input} w-32`}
              value={c.by}
              aria-label="Done by"
              onChange={(e) =>
                setCollab(collab.map((x, j) => (j === i ? { ...x, by: e.target.value } : x)))
              }
            >
              <option value="human">People</option>
              <option value="ai">AI</option>
            </select>
            <RemoveButton onClick={() => setCollab(collab.filter((_, j) => j !== i))} />
          </div>
        ))}
        <datalist id="collab-tasks">
          {TASKS.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <AddButton onClick={() => setCollab([...collab, { task: "", by: "human" }])}>
          Add a task
        </AddButton>
      </SheetSection>
      <SheetSection title="Record">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-slate-500">Last published by</dt>
          <dd className="text-slate-800">{prov.editedByName ?? "—"}</dd>
          <dt className="text-slate-500">On</dt>
          <dd className="text-slate-800">{prov.updated ?? "—"}</dd>
          {prov.source?.url && (
            <>
              <dt className="text-slate-500">Imported from</dt>
              <dd className="truncate">
                <a
                  className="text-brand hover:underline"
                  href={prov.source.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {prov.source.url}
                </a>
              </dd>
            </>
          )}
        </dl>
        <p className="text-xs text-slate-500">
          Who published it and when are set at each publish, with its note.
        </p>
      </SheetSection>
    </>
  );
}

export function AddButton(p: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-sans text-sm font-medium text-brand hover:bg-blue-50"
      onClick={p.onClick}
    >
      <Plus className="size-4" />
      {p.children}
    </button>
  );
}
