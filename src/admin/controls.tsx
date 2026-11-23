// The editors' controls: pickers for records, reorderable lists, links, the settings panel,
// menus, and the language being edited.

import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
  Check,
  ChevronsUpDown,
  GripVertical,
  ImageIcon,
  MoreHorizontal,
  Plus,
  X,
} from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { assetHash } from "../shared/asset-ref.ts";
import { api, type Json, type RecordRow } from "./api.ts";
import { input } from "./ui.tsx";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ── Records ──────────────────────────────────────────────────────────────────────

/** One type's records, drafts included, by id. */
export function useRecords(type: string) {
  const q = useQuery({ queryKey: ["records", type], queryFn: () => api.records(type) });
  const byId = useMemo(() => new Map((q.data ?? []).map((r) => [r.id, r])), [q.data]);
  return { rows: q.data ?? [], byId, loading: q.isLoading };
}

/** An image record's thumbnail, by the hash of its file. */
export function thumb(asset: Json | undefined, size: 160 | 320 = 160) {
  const hash = assetHash(asset?.file);
  return hash ? `/media/${hash}/${size}.webp` : null;
}

export function Thumb(p: { asset: Json | undefined; className?: string }) {
  const src = thumb(p.asset);
  return src ? (
    <img src={src} alt="" className={cx("rounded object-cover", p.className ?? "size-8")} />
  ) : (
    <span
      className={cx(
        "flex items-center justify-center rounded bg-slate-100 text-slate-400",
        p.className ?? "size-8",
      )}
    >
      <ImageIcon className="size-4" />
    </span>
  );
}

// ── Popovers ─────────────────────────────────────────────────────────────────────

/** Closes on a click outside it or on Escape. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current?.contains(e.target as Node) || close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

export type MenuItem = {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  checked?: boolean;
  hint?: string;
};

/** A "⋯" button with a short list of actions. */
export function Menu(p: {
  items: (MenuItem | false | null | undefined)[];
  label?: string;
  trigger?: ReactNode;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const items = p.items.filter(Boolean) as MenuItem[];
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={
          p.trigger
            ? ""
            : "inline-flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        }
        aria-label={p.label ?? "More"}
        aria-expanded={open}
        title={p.label ?? "More"}
        onClick={() => setOpen(!open)}
      >
        {p.trigger ?? <MoreHorizontal className="size-4" />}
      </button>
      {open && (
        <div
          role="menu"
          className={cx(
            "absolute top-full z-30 mt-1 min-w-56 rounded-lg border border-slate-200 bg-white p-1 font-sans shadow-lg",
            p.align === "left" ? "left-0" : "right-0",
          )}
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={cx(
                "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm",
                it.danger ? "text-red-700 hover:bg-red-50" : "text-slate-700 hover:bg-slate-100",
              )}
              onClick={() => (setOpen(false), it.onSelect())}
            >
              {it.icon ? (
                <it.icon className="size-4 shrink-0 opacity-70" />
              ) : it.checked !== undefined ? (
                <Check className={cx("size-4 shrink-0", !it.checked && "invisible")} />
              ) : null}
              <span className="flex-1">{it.label}</span>
              {it.hint && <span className="text-xs text-slate-400">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Choose a record by typing part of its name. `value` shows the current choice; without
 * one it's an "add" button (`addLabel`) that hands each choice to `onChange`.
 */
export function RecordPicker(p: {
  type: string;
  value?: string | undefined;
  onChange: (id: string | undefined) => void;
  placeholder?: string;
  addLabel?: string;
  exclude?: string[];
  /** The rows to offer; all of the type's by default. */
  filter?: (r: RecordRow) => boolean;
  render?: (r: RecordRow) => ReactNode;
  clearable?: boolean;
}) {
  const { rows, byId } = useRecords(p.type);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const ref = useDismiss(open, () => setOpen(false));
  const list = useRef<HTMLUListElement>(null);
  const options = rows.filter(
    (r) =>
      !p.exclude?.includes(r.id) &&
      (!p.filter || p.filter(r)) &&
      (!q || `${r.label} ${r.id}`.toLowerCase().includes(q.toLowerCase())),
  );
  useLayoutEffect(() => setActive(0), [q, open]);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const choose = (id: string | undefined) => {
    p.onChange(id);
    setOpen(false);
    setQ("");
  };
  const current = p.value ? byId.get(p.value) : undefined;
  const show = p.render ?? ((r: RecordRow) => r.label);
  const adding = p.addLabel !== undefined;

  return (
    <div ref={ref} className="relative">
      {adding ? (
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-brand hover:bg-blue-50"
          onClick={() => setOpen(!open)}
        >
          <Plus className="size-4" />
          {p.addLabel}
        </button>
      ) : (
        <button
          type="button"
          className={cx(input, "flex min-h-9 items-center gap-2 text-left")}
          onClick={() => setOpen(!open)}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <span className="min-w-0 flex-1 truncate">
            {current ? (
              show(current)
            ) : p.value ? (
              <span className="text-red-700">{p.value} (not found)</span>
            ) : (
              <span className="text-slate-400">{p.placeholder ?? "Choose…"}</span>
            )}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-slate-400" />
        </button>
      )}
      {open && (
        <div className="absolute top-full left-0 z-30 mt-1 w-[min(28rem,90vw)] rounded-lg border border-slate-200 bg-white font-sans shadow-lg">
          <div className="border-b border-slate-100 p-2">
            <input
              autoFocus
              className={input}
              placeholder="Type to find…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
                if (step) {
                  e.preventDefault();
                  setActive((a) => Math.max(0, Math.min(a + step, options.length - 1)));
                } else if (e.key === "Enter" && options[active]) {
                  e.preventDefault();
                  choose(options[active].id);
                }
              }}
              role="combobox"
              aria-expanded
              aria-controls="picker-options"
            />
          </div>
          <ul ref={list} id="picker-options" role="listbox" className="max-h-72 overflow-auto p-1">
            {p.clearable && p.value && (
              <li>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-slate-500 hover:bg-slate-100"
                  onClick={() => choose(undefined)}
                >
                  <X className="size-4" /> None
                </button>
              </li>
            )}
            {options.map((r, i) => (
              <li key={r.id} role="option" aria-selected={r.id === p.value}>
                <button
                  type="button"
                  className={cx(
                    "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm",
                    i === active ? "bg-slate-100" : "hover:bg-slate-50",
                  )}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(r.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{show(r)}</span>
                  {r.id === p.value && <Check className="size-4 shrink-0 text-brand" />}
                </button>
              </li>
            ))}
            {!options.length && <li className="px-2.5 py-2 text-sm text-slate-500">No matches</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

// ── Reorderable lists ────────────────────────────────────────────────────────────

/**
 * Items you drag by their handle, or move with the arrow keys while the handle has focus.
 * `render` gets the handle to place.
 */
export function Sortable<T>(p: {
  items: T[];
  keyOf: (item: T, i: number) => string;
  onReorder: (items: T[]) => void;
  render: (item: T, i: number, handle: ReactNode) => ReactNode;
  className?: string;
  as?: "ul" | "ol";
}) {
  const [armed, setArmed] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= p.items.length) return;
    const next = [...p.items];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    p.onReorder(next);
  };
  const List = p.as ?? "ul";
  return (
    <List className={p.className}>
      {p.items.map((item, i) => {
        const handle = (
          <button
            type="button"
            className="inline-flex size-7 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
            title="Drag to reorder (or focus and use ↑ ↓)"
            aria-label="Reorder"
            onMouseDown={() => setArmed(i)}
            onMouseUp={() => setArmed(null)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const to = i + (e.key === "ArrowUp" ? -1 : 1);
                move(i, to);
                const btn = e.currentTarget;
                requestAnimationFrame(() => {
                  const list = btn.closest("ul,ol");
                  (
                    list?.children[to]?.querySelector('[aria-label="Reorder"]') as HTMLElement
                  )?.focus();
                });
              }
            }}
          >
            <GripVertical className="size-4" />
          </button>
        );
        return (
          <li
            key={p.keyOf(item, i)}
            draggable={armed === i}
            onDragStart={(e) => {
              setDragging(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragEnd={() => (setArmed(null), setDragging(null), setOver(null))}
            onDragOver={(e) => {
              if (dragging === null) return;
              e.preventDefault();
              setOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging !== null) move(dragging, i);
              setDragging(null);
              setOver(null);
              setArmed(null);
            }}
            className={cx(
              "relative",
              dragging === i && "opacity-40",
              over === i &&
                dragging !== null &&
                dragging !== i &&
                (dragging < i
                  ? "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-brand"
                  : "before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-brand"),
            )}
          >
            {p.render(item, i, handle)}
          </li>
        );
      })}
    </List>
  );
}

export type LinkValue = { label: string; href: string };

/** A short list of links: each its text and where it goes, on one line. */
export function LinkList(p: {
  value: LinkValue[] | undefined;
  onChange: (v: LinkValue[] | undefined) => void;
  addLabel?: string;
}) {
  const items = p.value ?? [];
  const set = (next: LinkValue[]) => p.onChange(next.length ? next : undefined);
  return (
    <div>
      <Sortable
        items={items}
        keyOf={(_, i) => String(i)}
        onReorder={set}
        className="space-y-1.5"
        render={(link, i, handle) => (
          <div className="flex items-center gap-1.5">
            {handle}
            <div className="w-2/5 shrink-0">
              <input
                className={input}
                placeholder="Text"
                aria-label="Link text"
                value={link.label}
                onChange={(e) =>
                  set(items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
                }
              />
            </div>
            <div className="min-w-0 flex-1">
              <input
                className={cx(input, "font-mono text-xs")}
                placeholder="https://… or /a/page/"
                aria-label="Link address"
                value={link.href}
                onChange={(e) =>
                  set(items.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)))
                }
              />
            </div>
            <RemoveButton onClick={() => set(items.filter((_, j) => j !== i))} />
          </div>
        )}
      />
      <button
        type="button"
        className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-brand hover:bg-blue-50"
        onClick={() => set([...items, { label: "", href: "" }])}
      >
        <Plus className="size-4" />
        {p.addLabel ?? "Add link"}
      </button>
    </div>
  );
}

export function RemoveButton(p: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      className="inline-flex size-7 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-700"
      title={p.label ?? "Remove"}
      aria-label={p.label ?? "Remove"}
      onClick={p.onClick}
    >
      <X className="size-4" />
    </button>
  );
}

// ── Form pieces ──────────────────────────────────────────────────────────────────

/**
 * A field's name above it, and help below. It labels the one control inside; `group` is for
 * several controls (a list of links), which it names as a group instead.
 */
export function Labeled(p: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  required?: boolean;
  className?: string;
  group?: boolean;
}) {
  const body = (
    <>
      <span className="mb-1.5 block text-sm font-medium text-slate-900">
        {p.label}
        {p.required && <span className="text-red-500"> *</span>}
      </span>
      {p.children}
      {p.hint && <span className="mt-1 block text-xs text-slate-500">{p.hint}</span>}
    </>
  );
  return p.group ? (
    <div role="group" aria-label={p.label} className={cx("block", p.className)}>
      {body}
    </div>
  ) : (
    <label className={cx("block", p.className)}>{body}</label>
  );
}

/** A handful of choices side by side, one picked. */
export function Choice<T extends string | number>(p: {
  value: T | undefined;
  options: { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={p.label} className="grid gap-2 sm:grid-cols-3">
      {p.options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={p.value === o.value}
          className={cx(
            "rounded-lg border px-3 py-2 text-left text-sm transition",
            p.value === o.value
              ? "border-brand bg-blue-50/60 ring-1 ring-brand"
              : "border-slate-200 hover:border-slate-300",
          )}
          onClick={() => p.onChange(o.value)}
        >
          <span className="block font-medium text-slate-900">{o.label}</span>
          {o.hint && <span className="mt-0.5 block text-xs text-slate-500">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/** A textarea that grows with its text: headings and titles edited in place. */
export function AutoText(
  p: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> & {
    value: string | undefined;
    onChange: (v: string) => void;
  },
) {
  const { value, onChange, className, ...rest } = p;
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={cx(
        "block w-full resize-none overflow-hidden border-0 bg-transparent p-0 focus:ring-0 focus:outline-none",
        className,
      )}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      {...rest}
    />
  );
}

// ── The settings panel ───────────────────────────────────────────────────────────

export function Sheet(p: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!p.open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p.open, p.onClose]);
  if (!p.open) return null;
  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
      aria-modal
      aria-label={p.title}
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-slate-900/20"
        onClick={p.onClose}
      />
      <aside className="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
        <header className="flex items-start gap-3 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900">{p.title}</h2>
            {p.description && <p className="mt-0.5 text-sm text-slate-500">{p.description}</p>}
          </div>
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
            aria-label="Close"
            onClick={p.onClose}
          >
            <X className="size-4" />
          </button>
        </header>
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">{p.children}</div>
      </aside>
    </div>
  );
}

export function SheetSection(p: { title: string; children: ReactNode; description?: ReactNode }) {
  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{p.title}</h3>
        {p.description && <p className="mt-1 text-sm text-slate-500">{p.description}</p>}
      </div>
      {p.children}
    </section>
  );
}

// ── The language being edited ────────────────────────────────────────────────────

export type Language = { locale: string; label: string };

export function useLanguages(): Language[] {
  return (
    useQuery({ queryKey: ["pages"], queryFn: api.pages }).data?.languages ?? [
      { locale: "en", label: "English" },
    ]
  );
}

/** Which language an entity's translated text is being edited in. */
export const EditLocale = createContext<{ locale: string; languages: Language[] }>({
  locale: "en",
  languages: [{ locale: "en", label: "English" }],
});

/**
 * Text kept in every language (`{ en, ga, … }`), edited in the language chosen in the
 * header, with the English shown alongside when editing another.
 */
export function LocalizedInput(p: {
  value: Record<string, string> | undefined;
  onChange: (v: Record<string, string> | undefined) => void;
  multiline?: boolean;
  placeholder?: string;
  label?: string;
}) {
  const { locale, languages } = useContext(EditLocale);
  const value = p.value ?? {};
  const set = (text: string) => {
    const next = { ...value, [locale]: text };
    if (!text) delete next[locale];
    p.onChange(Object.keys(next).length ? next : undefined);
  };
  const english = locale !== "en" ? value.en : undefined;
  const others = languages.filter((l) => l.locale !== locale && value[l.locale]).length;
  const props = {
    className: input,
    lang: locale,
    "aria-label": p.label,
    placeholder: english ?? p.placeholder,
    value: value[locale] ?? "",
  };
  return (
    <div>
      {p.multiline ? (
        <textarea {...props} rows={4} onChange={(e) => set(e.target.value)} />
      ) : (
        <input {...props} onChange={(e) => set(e.target.value)} />
      )}
      {english !== undefined ? (
        <p className="mt-1 text-xs text-slate-500">
          <span className="font-medium">English:</span> {english || "—"}
        </p>
      ) : (
        others === 0 &&
        languages.length > 1 &&
        value[locale] && (
          <p className="mt-1 text-xs text-slate-500">
            Only in {languages.find((l) => l.locale === locale)?.label ?? locale} so far: choose
            another language above to translate it.
          </p>
        )
      )}
    </div>
  );
}

/** Pick the language for an entity's translated text. */
export function LanguageMenu(p: {
  value: string;
  onChange: (locale: string) => void;
  languages: Language[];
  /** Per language: whether it exists (a document's translations). */
  has?: (locale: string) => boolean;
  suffix?: (locale: string) => string | undefined;
}) {
  const current = p.languages.find((l) => l.locale === p.value);
  return (
    <Menu
      label="Language"
      align="right"
      trigger={
        <span className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-slate-700 ring-1 ring-slate-300 ring-inset hover:bg-slate-50">
          {current?.label ?? p.value}
          <ChevronsUpDown className="size-3.5 text-slate-400" />
        </span>
      }
      items={p.languages.map((l) => ({
        label: l.label,
        checked: l.locale === p.value,
        hint: p.suffix?.(l.locale),
        onSelect: () => p.onChange(l.locale),
      }))}
    />
  );
}
