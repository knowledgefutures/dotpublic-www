import { useQuery } from "@tanstack/react-query";
import { NavLink, Outlet } from "react-router";
import { api } from "./api.ts";

const NAV = [
  ["/", "Overview"],
  ["/pages", "Pages"],
  ["/records/Person", "People"],
  ["/records/Organization", "Organisations"],
  ["/records/Instrument", "Instruments"],
  ["/records/Asset", "Images"],
  ["/records/SiteSettings", "Site settings"],
  ["/history", "History"],
] as const;

export function Shell() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, retry: false });
  const overview = useQuery({
    queryKey: ["overview"],
    queryFn: api.overview,
    enabled: me.isSuccess,
  });

  if (me.error) {
    return (
      <main className="mx-auto max-w-lg p-10 text-sm">
        <h1 className="mb-2 text-lg font-semibold">No editing access</h1>
        <p className="mb-4 text-slate-600">{me.error.message}</p>
        <a className="text-blue-700 underline" href="/auth/logout">
          Sign out
        </a>
      </main>
    );
  }
  const drafts = overview.data?.drafts.length ?? 0;
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded px-2 py-1 ${isActive ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-200"}`;
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2 text-sm">
          <a href="/" className="font-semibold" target="_blank" rel="noreferrer">
            dotPublic
          </a>
          <nav className="flex flex-wrap gap-1">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === "/"} className={link}>
                {label}
                {to === "/" && drafts > 0 && (
                  <span className="ml-1 rounded bg-amber-400 px-1 text-xs text-slate-900">
                    {drafts}
                  </span>
                )}
              </NavLink>
            ))}
            {me.data?.role === "admin" && (
              <NavLink to="/users" className={link}>
                Users
              </NavLink>
            )}
          </nav>
          <span className="ml-auto text-slate-500">{me.data?.name}</span>
          <a className="text-slate-500 hover:text-slate-900" href="/auth/logout">
            Sign out
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-5">
        {me.data ? <Outlet /> : <p className="text-sm text-slate-500">Loading…</p>}
      </main>
    </div>
  );
}
