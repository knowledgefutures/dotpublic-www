// Forms built from the collection's JSON Schemas (src/shared/schema.ts). The schema
// decides the widget, so a field or type added to the content model is editable here
// without new code:
//   x-ref → a picker of that type's records     x-markdown → Markdown with a preview
//   x-system → shown, not edited                patternProperties by locale → one input per language
//   a { $file } object → an upload             arrays → add, remove, reorder

import { useQuery } from "@tanstack/react-query";
import { marked } from "marked";
import { useState } from "react";
import { api, type Json, type Schema } from "./api.ts";
import { input } from "./ui.tsx";

export type Languages = { locale: string; label: string }[];

const humanize = (key: string) =>
  key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

export function Field(p: {
  schema: Schema;
  value: any;
  onChange: (v: any) => void;
  label: string;
  required?: boolean;
  languages: Languages;
  hide?: string[];
}) {
  const { schema: s } = p;
  const hint = s.description && <p className="mt-1 text-xs text-slate-500">{s.description}</p>;
  const wrap = (control: React.ReactNode, block = false) => (
    <label className={`block ${block ? "" : "max-w-2xl"}`}>
      <span className="mb-1.5 block text-sm font-medium text-slate-900">
        {p.label}
        {p.required && <span className="text-red-500"> *</span>}
      </span>
      {control}
      {hint}
    </label>
  );

  if (s["x-system"]) return wrap(<ReadOnly value={p.value} />);
  if (s.enum) {
    return wrap(
      <select
        className={input}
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
      <RefSelect type={s["x-ref"]} value={p.value} onChange={p.onChange} required={p.required} />,
    );
  if (s.type === "string") {
    if (s["x-markdown"])
      return wrap(
        <Markdown value={p.value ?? ""} onChange={(v) => p.onChange(v || undefined)} />,
        true,
      );
    const type = s.format === "date" ? "date" : s.format === "uri" ? "url" : "text";
    const long = type === "text" && typeof p.value === "string" && p.value.length > 80;
    return wrap(
      long ? (
        <textarea
          className={input}
          rows={3}
          value={p.value ?? ""}
          onChange={(e) => p.onChange(e.target.value || undefined)}
        />
      ) : (
        <input
          className={input}
          type={type}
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
  if (s.type === "array") return <ArrayField {...p} />;
  if (s.type === "object") {
    if (s.properties?.$file) return wrap(<FileField value={p.value} onChange={p.onChange} />);
    if (s.patternProperties) return <Localized {...p} />;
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
  languages: Languages;
  hide?: string[];
  flat?: boolean;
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
    <div className="space-y-5">
      {fields.map(([k, s]) => (
        <Field
          key={k}
          schema={s as Schema}
          value={value[k]}
          onChange={(v) => set(k, v)}
          label={humanize(k)}
          required={required.has(k)}
          languages={p.languages}
        />
      ))}
    </div>
  );
  if (p.flat) return body;
  return (
    <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
      <legend className="px-1.5 text-sm font-medium text-slate-900">{p.label}</legend>
      {body}
    </fieldset>
  );
}

function Localized(p: {
  schema: Schema;
  value: any;
  onChange: (v: any) => void;
  label: string;
  languages: Languages;
}) {
  const value: Json = p.value ?? {};
  return (
    <fieldset className="max-w-2xl rounded-lg border border-slate-200 bg-slate-50/50 p-4">
      <legend className="px-1.5 text-sm font-medium text-slate-900">{p.label}</legend>
      <div className="space-y-1.5">
        {p.languages.map((l) => (
          <label key={l.locale} className="flex items-center gap-2">
            <span className="w-20 shrink-0 text-sm text-slate-500">{l.label}</span>
            <input
              className={input}
              lang={l.locale}
              value={value[l.locale] ?? ""}
              onChange={(e) => {
                const next = { ...value, [l.locale]: e.target.value };
                if (!e.target.value) delete next[l.locale];
                p.onChange(Object.keys(next).length ? next : undefined);
              }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function MapField(p: { value: any; onChange: (v: any) => void; label: string }) {
  const entries = Object.entries((p.value ?? {}) as Record<string, string>);
  const [key, setKey] = useState("");
  const update = (next: Record<string, string>) =>
    p.onChange(Object.keys(next).length ? next : undefined);
  return (
    <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
      <legend className="px-1.5 text-sm font-medium text-slate-900">{p.label}</legend>
      <table className="w-full text-sm">
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k}>
              <td className="w-56 py-0.5 pr-2 align-top font-mono text-xs text-slate-600">{k}</td>
              <td className="py-0.5">
                <input
                  className={input}
                  value={v}
                  onChange={(e) => update({ ...Object.fromEntries(entries), [k]: e.target.value })}
                />
              </td>
              <td className="w-8 text-right">
                <button
                  type="button"
                  className="text-slate-400 hover:text-red-600"
                  title="Remove"
                  onClick={() => update(Object.fromEntries(entries.filter(([x]) => x !== k)))}
                >
                  ×
                </button>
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
  languages: Languages;
}) {
  const items: unknown[] = Array.isArray(p.value) ? p.value : [];
  const item = p.schema.items as Schema;
  const set = (next: unknown[]) => p.onChange(next.length || p.required ? next : undefined);
  const move = (i: number, d: number) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set(next);
  };
  const blank = item.type === "object" ? {} : item.type === "string" ? "" : undefined;
  return (
    <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
      <legend className="px-1.5 text-sm font-medium text-slate-900">
        {p.label} <span className="font-normal text-slate-400">({items.length})</span>
      </legend>
      <ol className="space-y-2">
        {items.map((v, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="w-5 pt-1 text-right text-xs text-slate-400">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <Field
                schema={item}
                value={v}
                onChange={(nv) => set(items.map((x, j) => (j === i ? nv : x)))}
                label=""
                required
                languages={p.languages}
              />
            </div>
            <div className="flex shrink-0 gap-1 pt-1 text-xs">
              <button
                type="button"
                className="text-slate-500 disabled:opacity-30"
                disabled={i === 0}
                onClick={() => move(i, -1)}
                title="Move up"
              >
                ↑
              </button>
              <button
                type="button"
                className="text-slate-500 disabled:opacity-30"
                disabled={i === items.length - 1}
                onClick={() => move(i, 1)}
                title="Move down"
              >
                ↓
              </button>
              <button
                type="button"
                className="text-slate-400 hover:text-red-600"
                onClick={() => set(items.filter((_, j) => j !== i))}
                title="Remove"
              >
                ×
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="mt-3 text-sm font-medium text-brand hover:underline"
        onClick={() => set([...items, blank])}
      >
        + Add
      </button>
    </fieldset>
  );
}

function RefSelect(p: {
  type: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  required?: boolean | undefined;
}) {
  const { data = [] } = useQuery({
    queryKey: ["records", p.type],
    queryFn: () => api.records(p.type),
  });
  return (
    <select
      className={input}
      value={p.value ?? ""}
      onChange={(e) => p.onChange(e.target.value || undefined)}
    >
      {!p.required && <option value="">—</option>}
      {p.value && !data.some((r) => r.id === p.value) && (
        <option value={p.value}>{p.value} (not found)</option>
      )}
      {data.map((r) => (
        <option key={r.id} value={r.id}>
          {r.label}
          {r.locale ? ` (${r.locale})` : ""} — {r.id}
        </option>
      ))}
    </select>
  );
}

function Markdown(p: { value: string; onChange: (v: string) => void }) {
  const [preview, setPreview] = useState(false);
  return (
    <div className="overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-inset ring-slate-300 focus-within:ring-2 focus-within:ring-brand">
      <div className="flex gap-3 border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
        <button
          type="button"
          className={preview ? "text-slate-500" : "font-semibold"}
          onClick={() => setPreview(false)}
        >
          Write
        </button>
        <button
          type="button"
          className={preview ? "font-semibold" : "text-slate-500"}
          onClick={() => setPreview(true)}
        >
          Preview
        </button>
        <span className="ml-auto text-slate-400">Markdown</span>
      </div>
      {preview ? (
        <div
          className="prose-sm max-w-none px-3 py-2 text-sm [&_a]:text-blue-700 [&_a]:underline [&_li]:ml-5 [&_li]:list-disc [&_p]:mb-2"
          dangerouslySetInnerHTML={{ __html: marked.parse(p.value, { async: false }) as string }}
        />
      ) : (
        <textarea
          className="block w-full resize-y border-0 px-3 py-2 font-mono text-[13px] leading-5 focus:ring-0 focus:outline-none"
          rows={Math.min(24, Math.max(4, p.value.split("\n").length + 1))}
          value={p.value}
          onChange={(e) => p.onChange(e.target.value)}
        />
      )}
    </div>
  );
}

function FileField(p: { value: { $file: string } | undefined; onChange: (v: any) => void }) {
  const [busy, setBusy] = useState(false);
  const hash = p.value?.$file?.slice(7);
  return (
    <div className="flex items-center gap-3">
      {hash && (
        <img
          src={`/media/${hash}/160.webp`}
          alt=""
          className="size-20 rounded-lg border border-slate-200 object-cover"
        />
      )}
      <code className="text-xs text-slate-500">{hash ? `${hash.slice(0, 12)}…` : "No file"}</code>
      <label className="cursor-pointer text-sm font-medium text-brand hover:underline">
        {busy ? "Uploading…" : hash ? "Replace" : "Upload"}
        <input
          type="file"
          className="hidden"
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
