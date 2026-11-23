// Forms built from the collection's JSON Schemas (src/shared/schema.ts), for records without
// an editor of their own (the site settings). The schema decides the widget, so a field or
// type added to the content model is editable here without new code:
//   x-ref → a picker of that type's records     x-markdown → formatted text
//   x-system → shown, not edited                patternProperties by locale → the language being edited
//   a { $asset } object → an upload            a list of links → one line per link
//   other lists → reorderable items

import { useState } from "react";
import { assetHash } from "../shared/asset-ref.ts";
import { api, type Json, type Schema } from "./api.ts";
import { LinkList, LocalizedInput, RecordPicker, RemoveButton, Sortable } from "./controls.tsx";
import { RichText } from "./rich-text.tsx";
import { input } from "./ui.tsx";

const humanize = (key: string) =>
  key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const isLink = (s: Schema | undefined) =>
  s?.type === "object" &&
  Object.keys(s.properties ?? {})
    .sort()
    .join() === "href,label";

export function Field(p: {
  schema: Schema;
  value: any;
  onChange: (v: any) => void;
  label: string;
  required?: boolean;
  /** No help text: an item in a list, where the first one would repeat down the list. */
  compact?: boolean;
}) {
  const { schema: s } = p;
  const hint = s.description && !p.compact && (
    <p className="mt-1 text-xs text-slate-500">{s.description}</p>
  );
  const wrap = (control: React.ReactNode, block = false) => (
    <div className={`block ${block ? "" : "max-w-2xl"}`}>
      {p.label && (
        <span className="mb-1.5 block text-sm font-medium text-slate-900">
          {p.label}
          {p.required && <span className="text-red-500"> *</span>}
        </span>
      )}
      {control}
      {hint}
    </div>
  );

  if (s["x-system"]) return wrap(<ReadOnly value={p.value} />);
  if (s.enum) {
    return wrap(
      <select
        className={input}
        aria-label={p.label}
        value={p.value ?? ""}
        onChange={(e) =>
          p.onChange(
            e.target.value === ""
              ? undefined
              : typeof s.enum[0] === "number"
                ? Number(e.target.value)
                : e.target.value,
          )
        }
      >
        {!p.required && <option value="">—</option>}
        {s.enum.map((v: string | number) => (
          <option key={String(v)} value={v}>
            {String(v)}
          </option>
        ))}
      </select>,
    );
  }
  if (s["x-ref"])
    return wrap(
      <RecordPicker
        type={s["x-ref"]}
        value={p.value}
        onChange={p.onChange}
        clearable={!p.required}
      />,
    );
  if (s.type === "string") {
    if (s["x-markdown"])
      return wrap(
        <RichText look="field" value={p.value} onChange={p.onChange} label={p.label} />,
        true,
      );
    const type = s.format === "date" ? "date" : s.format === "uri" ? "url" : "text";
    const long = type === "text" && typeof p.value === "string" && p.value.length > 80;
    return wrap(
      long ? (
        <textarea
          className={input}
          rows={3}
          aria-label={p.label}
          value={p.value ?? ""}
          onChange={(e) => p.onChange(e.target.value || undefined)}
        />
      ) : (
        <input
          className={input}
          type={type}
          aria-label={p.label}
          value={p.value ?? ""}
          onChange={(e) => p.onChange(e.target.value || undefined)}
        />
      ),
    );
  }
  if (s.type === "integer" || s.type === "number") {
    return wrap(
      <input
        className={`${input} w-32`}
        type="number"
        aria-label={p.label}
        value={p.value ?? ""}
        onChange={(e) => p.onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      />,
    );
  }
  if (s.type === "boolean") {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={!!p.value}
          onChange={(e) => p.onChange(e.target.checked || undefined)}
        />
        {p.label}
      </label>
    );
  }
  if (s.type === "array") {
    if (isLink(s.items))
      return wrap(
        <LinkList
          value={p.value}
          onChange={(v) => p.onChange(v ?? (p.required ? [] : undefined))}
        />,
        true,
      );
    return wrap(<ArrayField {...p} />, true);
  }
  if (s.type === "object") {
    if (s.properties?.$asset) return wrap(<FileField value={p.value} onChange={p.onChange} />);
    if (s.patternProperties)
      return wrap(<LocalizedInput value={p.value} onChange={p.onChange} label={p.label} />);
    if (!s.properties && typeof s.additionalProperties === "object") return <MapField {...p} />;
    return <ObjectField {...p} />;
  }
  return wrap(<ReadOnly value={p.value} />);
}

/** An object's fields. Empty optional fields are dropped, so records only say what's set. */
export function ObjectField(p: {
  schema: Schema;
  value: any;
  onChange: (v: any) => void;
  label: string;
  hide?: string[];
  flat?: boolean;
  /** Short fields side by side, as in a list item. */
  inline?: boolean;
}) {
  const value: Json = p.value ?? {};
  const required = new Set<string>(p.schema.required ?? []);
  const set = (k: string, v: unknown) => {
    const next = { ...value };
    if (
      v === undefined ||
      (typeof v === "object" &&
        v !== null &&
        !Array.isArray(v) &&
        Object.keys(v).length === 0 &&
        !required.has(k))
    )
      delete next[k];
    else next[k] = v;
    p.onChange(Object.keys(next).length ? next : required.size ? next : undefined);
  };
  const fields = Object.entries(p.schema.properties ?? {}).filter(([k]) => !p.hide?.includes(k));
  const body = (
    <div
      className={
        p.inline
          ? `grid gap-3 ${fields.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`
          : "space-y-5"
      }
    >
      {fields.map(([k, s]) => (
        <Field
          key={k}
          schema={s as Schema}
          value={value[k]}
          onChange={(v) => set(k, v)}
          label={humanize(k)}
          required={required.has(k)}
          compact={p.inline}
        />
      ))}
    </div>
  );
  if (p.flat) return body;
  return (
    <fieldset className="rounded-lg border border-slate-200 p-4">
      {p.label && <legend className="px-1.5 text-sm font-medium text-slate-900">{p.label}</legend>}
      {body}
    </fieldset>
  );
}

function MapField(p: { value: any; onChange: (v: any) => void; label: string }) {
  const entries = Object.entries((p.value ?? {}) as Record<string, string>);
  const [key, setKey] = useState("");
  const update = (next: Record<string, string>) =>
    p.onChange(Object.keys(next).length ? next : undefined);
  return (
    <fieldset className="rounded-lg border border-slate-200 p-4">
      <legend className="px-1.5 text-sm font-medium text-slate-900">{p.label}</legend>
      <table className="w-full text-sm">
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k}>
              <td className="w-56 py-0.5 pr-2 align-middle font-mono text-xs text-slate-600">
                {k}
              </td>
              <td className="py-0.5">
                <input
                  className={input}
                  aria-label={k}
                  value={v}
                  onChange={(e) => update({ ...Object.fromEntries(entries), [k]: e.target.value })}
                />
              </td>
              <td className="w-8 text-right">
                <RemoveButton
                  onClick={() => update(Object.fromEntries(entries.filter(([x]) => x !== k)))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex gap-2">
        <input
          className={`${input} w-56`}
          placeholder="New key"
          value={key}
          onChange={(e) => setKey(e.target.value.trim())}
        />
        <button
          type="button"
          className="text-sm font-medium text-brand hover:underline"
          disabled={!key}
          onClick={() => (update({ ...Object.fromEntries(entries), [key]: "" }), setKey(""))}
        >
          Add
        </button>
      </div>
    </fieldset>
  );
}

function ArrayField(p: {
  schema: Schema;
  value: any;
  onChange: (v: any) => void;
  label: string;
  required?: boolean;
}) {
  const items: unknown[] = Array.isArray(p.value) ? p.value : [];
  const item = p.schema.items as Schema;
  const set = (next: unknown[]) => p.onChange(next.length || p.required ? next : undefined);
  const blank = item.type === "object" ? {} : item.type === "string" ? "" : undefined;
  return (
    <div>
      <Sortable
        items={items}
        keyOf={(_, i) => String(i)}
        onReorder={set}
        className="space-y-2"
        render={(v, i, handle) => (
          <div
            className={`flex items-start gap-1.5 ${item.type === "object" ? "rounded-lg border border-slate-200 p-2" : ""}`}
          >
            <span className="pt-1">{handle}</span>
            <div className="min-w-0 flex-1">
              {item.type === "object" && item.properties && !item.properties.$asset ? (
                <ObjectField
                  schema={item}
                  value={v}
                  onChange={(nv) => set(items.map((x, j) => (j === i ? (nv ?? {}) : x)))}
                  label=""
                  flat
                  inline
                />
              ) : (
                <Field
                  schema={item}
                  value={v}
                  onChange={(nv) => set(items.map((x, j) => (j === i ? nv : x)))}
                  label=""
                  required
                />
              )}
            </div>
            <span className="pt-1">
              <RemoveButton onClick={() => set(items.filter((_, j) => j !== i))} />
            </span>
          </div>
        )}
      />
      <button
        type="button"
        className="mt-2 text-sm font-medium text-brand hover:underline"
        onClick={() => set([...items, blank])}
      >
        + Add
      </button>
    </div>
  );
}

function FileField(p: { value: Json | undefined; onChange: (v: any) => void }) {
  const [busy, setBusy] = useState(false);
  const hash = assetHash(p.value);
  return (
    <div className="flex items-center gap-3">
      {hash && (
        <img
          src={`/media/${hash}/160.webp`}
          alt=""
          className="size-20 rounded-lg border border-slate-200 object-cover"
        />
      )}
      <label className="cursor-pointer text-sm font-medium text-brand hover:underline">
        {busy ? "Uploading…" : hash ? "Replace" : "Upload"}
        <input
          type="file"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setBusy(true);
            try {
              p.onChange((await api.upload(f)).file);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
    </div>
  );
}

function ReadOnly(p: { value: unknown }) {
  if (p.value === undefined || p.value === null || p.value === "")
    return <p className="text-sm text-slate-400">Set when published</p>;
  if (typeof p.value === "object")
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs text-slate-600">
        {Object.entries(p.value as Json).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-500">{k}</dt>
            <dd className="break-all">{String(v)}</dd>
          </div>
        ))}
      </dl>
    );
  return <p className="text-sm break-words text-slate-600">{String(p.value)}</p>;
}
