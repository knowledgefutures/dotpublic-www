// The admin's building blocks. One look throughout: white cards on a light grey canvas,
// the dotPublic blue for primary actions, Inter, quiet borders.

import type { LucideIcon } from "lucide-react";
import { AlertTriangle, CheckCircle2, Info, Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ── Buttons ──────────────────────────────────────────────────────────────────────

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-brand text-white shadow-sm hover:bg-brand-dark disabled:bg-brand/50",
  secondary: "bg-white text-slate-800 ring-1 ring-inset ring-slate-300 shadow-sm hover:bg-slate-50",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  danger: "bg-white text-red-700 ring-1 ring-inset ring-red-200 shadow-sm hover:bg-red-50",
};
const BUTTON =
  "inline-flex items-center justify-center gap-1.5 rounded-md px-3 h-9 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export function Button({
  variant = "secondary",
  icon: Icon,
  busy,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  icon?: LucideIcon;
  busy?: boolean;
}) {
  return (
    <button {...rest} className={cx(BUTTON, VARIANT[variant], className)}>
      {busy ? (
        <Loader2 className="size-4 animate-spin" />
      ) : Icon ? (
        <Icon className="size-4" />
      ) : null}
      {children}
    </button>
  );
}

export function ButtonLink({
  to,
  variant = "secondary",
  icon: Icon,
  children,
}: {
  to: string;
  variant?: Variant;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={cx(BUTTON, VARIANT[variant])}>
      {Icon && <Icon className="size-4" />}
      {children}
    </Link>
  );
}

// ── Layout ───────────────────────────────────────────────────────────────────────

export function PageHeader(p: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  crumbs?: { label: string; to: string }[];
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end gap-4">
      <div className="min-w-0 flex-1">
        {p.crumbs && (
          <nav className="mb-1 flex items-center gap-1.5 text-sm text-slate-500">
            {p.crumbs.map((c) => (
              <span key={c.to} className="flex items-center gap-1.5">
                <Link to={c.to} className="hover:text-slate-800">
                  {c.label}
                </Link>
                <span className="text-slate-300">/</span>
              </span>
            ))}
          </nav>
        )}
        <h1 className="truncate text-2xl font-semibold tracking-tight text-slate-900">{p.title}</h1>
        {p.description && <p className="mt-1 max-w-3xl text-sm text-slate-500">{p.description}</p>}
      </div>
      {p.actions && <div className="flex shrink-0 items-center gap-2">{p.actions}</div>}
    </header>
  );
}

export function Card(p: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={cx("rounded-xl border border-slate-200 bg-white shadow-sm", p.className)}>
      {(p.title || p.actions) && (
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            {p.title && <h2 className="text-sm font-semibold text-slate-900">{p.title}</h2>}
            {p.description && <p className="mt-0.5 text-sm text-slate-500">{p.description}</p>}
          </div>
          {p.actions && <div className="flex shrink-0 items-center gap-2">{p.actions}</div>}
        </div>
      )}
      <div className={p.flush ? "" : "px-5 py-4"}>{p.children}</div>
    </section>
  );
}

export function Stat(p: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone?: "default" | "amber" | "blue" | "green";
  to?: string;
}) {
  const tone = {
    default: "bg-slate-100 text-slate-600",
    amber: "bg-amber-100 text-amber-700",
    blue: "bg-blue-100 text-brand",
    green: "bg-emerald-100 text-emerald-700",
  }[p.tone ?? "default"];
  const body = (
    <div className="flex items-start gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300">
      <div className={cx("rounded-lg p-2.5", tone)}>
        <p.icon className="size-5" />
      </div>
      <div className="min-w-0">
        <p className="text-sm text-slate-500">{p.label}</p>
        <p className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900">{p.value}</p>
        {p.hint && <p className="mt-0.5 truncate text-xs text-slate-500">{p.hint}</p>}
      </div>
    </div>
  );
  return p.to ? <Link to={p.to}>{body}</Link> : body;
}

export function Empty(p: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-400">
        <p.icon className="size-6" />
      </div>
      <p className="text-sm font-medium text-slate-900">{p.title}</p>
      {p.children && <div className="mt-1 max-w-sm text-sm text-slate-500">{p.children}</div>}
    </div>
  );
}

export function Notice(p: {
  tone: "error" | "warning" | "success" | "info";
  title?: ReactNode;
  items?: string[];
  children?: ReactNode;
}) {
  if (p.items && !p.items.length && !p.children) return null;
  const style = {
    error: ["border-red-200 bg-red-50 text-red-800", AlertTriangle],
    warning: ["border-amber-200 bg-amber-50 text-amber-900", AlertTriangle],
    success: ["border-emerald-200 bg-emerald-50 text-emerald-800", CheckCircle2],
    info: ["border-blue-200 bg-blue-50 text-blue-900", Info],
  } as const;
  const [cls, Icon] = style[p.tone];
  return (
    <div className={cx("flex gap-3 rounded-lg border px-4 py-3 text-sm", cls)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        {p.title && <p className="font-medium">{p.title}</p>}
        {p.children}
        {p.items && p.items.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {p.items.map((x) => (
              <li key={x} className="break-words">
                {x}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ── Tables and badges ────────────────────────────────────────────────────────────

export const table = "w-full text-sm";
export const th =
  "px-5 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-slate-500 bg-slate-50 border-b border-slate-200";
export const td = "px-5 py-3 border-b border-slate-100 align-top";
export const row = "hover:bg-slate-50/70";

const BADGE: Record<string, string> = {
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-blue-50 text-brand ring-blue-200",
  orange: "bg-orange-50 text-orange-800 ring-orange-200",
};
export function Badge(p: { tone?: keyof typeof BADGE; children: ReactNode }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
        BADGE[p.tone ?? "gray"],
      )}
    >
      {p.children}
    </span>
  );
}

const DRAFT = {
  new: ["green", "New"],
  change: ["amber", "Edited"],
  delete: ["red", "To delete"],
} as const;
export function DraftBadge(p: { kind: string | null | undefined }) {
  const d = p.kind ? DRAFT[p.kind as keyof typeof DRAFT] : null;
  return d ? <Badge tone={d[0]}>{d[1]}</Badge> : null;
}
const CHANGE = {
  added: ["green", "Added"],
  updated: ["amber", "Changed"],
  removed: ["red", "Removed"],
} as const;
export function ChangeBadge(p: { change: keyof typeof CHANGE }) {
  const c = CHANGE[p.change];
  return <Badge tone={c[0]}>{c[1]}</Badge>;
}

// ── Formatting ───────────────────────────────────────────────────────────────────

export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
export const ago = (iso: string | null | undefined) => {
  if (!iso) return "never";
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export const input =
  "block w-full rounded-md border-0 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-brand";
