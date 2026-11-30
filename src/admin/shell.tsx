import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
  Building2,
  CloudUpload,
  ExternalLink,
  FileText,
  History,
  Image,
  LayoutDashboard,
  LogOut,
  Scale,
  Send,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { api } from "./api.ts";

type Item = {
  to: string;
  label: string;
  icon: LucideIcon;
  count?: number | undefined;
  end?: boolean;
};

export function Shell() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, retry: false });
  const overview = useQuery({
    queryKey: ["overview"],
    queryFn: api.overview,
    enabled: me.isSuccess,
    refetchInterval: 30_000,
  });

  if (me.error) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <img src="/img/logo.svg" alt="dotPublic" className="mx-auto mb-6 h-8" />
          <h1 className="text-lg font-semibold text-slate-900">No editing access yet</h1>
          <p className="mt-2 text-sm text-slate-600">{me.error.message}</p>
          <form method="post" action="/auth/logout">
            <button
              type="submit"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
            >
              <LogOut className="size-4" /> Sign out
            </button>
          </form>
        </div>
      </main>
    );
  }

  const o = overview.data;
  const groups: { label: string; items: Item[] }[] = [
    { label: "", items: [{ to: "/", label: "Overview", icon: LayoutDashboard, end: true }] },
    {
      label: "Content",
      items: [
        { to: "/pages", label: "Pages", icon: FileText },
        { to: "/records/Person", label: "People", icon: Users },
        { to: "/records/Organization", label: "Organisations", icon: Building2 },
        { to: "/records/Instrument", label: "Laws & standards", icon: Scale },
        { to: "/records/Asset", label: "Images", icon: Image },
      ],
    },
    {
      label: "Site",
      items: [{ to: "/records/SiteSettings", label: "Site settings", icon: Settings }],
    },
    {
      label: "Publishing",
      items: [
        { to: "/publish", label: "Publish", icon: Send, count: o?.drafts.length },
        { to: "/underlay", label: "Underlay", icon: CloudUpload, count: o?.pending.length },
        { to: "/history", label: "History", icon: History },
      ],
    },
    ...(me.data?.role === "admin"
      ? [{ label: "Admin", items: [{ to: "/users", label: "Users", icon: ShieldCheck }] }]
      : []),
  ];
  const initials = (me.data?.name ?? "?")
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-20 flex w-64 flex-col border-r border-slate-200 bg-white">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-100 px-5">
          <img src="/img/logo.svg" alt="dotPublic" className="h-6" />
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
            Admin
          </span>
        </div>
        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {groups.map((g) => (
            <div key={g.label || "top"}>
              {g.label && (
                <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {g.label}
                </p>
              )}
              <ul className="space-y-0.5">
                {g.items.map((it) => (
                  <li key={it.to}>
                    <NavLink
                      to={it.to}
                      end={it.end ?? false}
                      className={({ isActive }) =>
                        `group flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm font-medium transition-colors ${isActive ? "bg-brand/[0.07] text-brand" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"}`
                      }
                    >
                      <it.icon className="size-4 shrink-0 opacity-80" />
                      <span className="flex-1 truncate">{it.label}</span>
                      {it.count ? (
                        <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">
                          {it.count}
                        </span>
                      ) : null}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="mb-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <ExternalLink className="size-4" /> View the site
          </a>
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <div className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-white">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">{me.data?.name}</p>
              <p className="truncate text-xs text-slate-500">
                {me.data?.email} · {me.data?.role}
              </p>
            </div>
            <form method="post" action="/auth/logout" className="flex">
              <button
                type="submit"
                title="Sign out"
                aria-label="Sign out"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <LogOut className="size-4" />
              </button>
            </form>
          </div>
        </div>
      </aside>
      <main className="pl-64">
        <div className="mx-auto max-w-7xl px-8 py-8">
          {me.data ? <Outlet /> : <p className="text-sm text-slate-500">Loading…</p>}
        </div>
      </main>
    </div>
  );
}
