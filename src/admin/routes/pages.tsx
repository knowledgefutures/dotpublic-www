import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api.ts";
import { DraftBadge, H1 } from "../ui.tsx";

const TYPE_LABEL: Record<string, string> = {
  Page: "Pages",
  Standard: "Standards",
  NewsItem: "News",
};

/** Every page, standard and news item, each language side by side. */
export function Pages() {
  const { data } = useQuery({ queryKey: ["pages"], queryFn: api.pages });
  const [q, setQ] = useState("");
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const groups = data.groups.filter(
    (g) =>
      !q ||
      g.route.includes(q) ||
      Object.values(g.items).some((i) => i.title.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <>
      <H1
        aside={
          <>
            <input
              className="rounded border border-slate-300 px-2 py-1 text-sm"
              placeholder="Filter"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Link
              className="rounded bg-slate-900 px-3 py-1 text-sm text-white"
              to="/records/Page/new"
            >
              New page
            </Link>
            <Link
              className="rounded border border-slate-300 bg-white px-3 py-1 text-sm"
              to="/records/NewsItem/new"
            >
              New story
            </Link>
          </>
        }
      >
        Pages
      </H1>
      {(["Page", "Standard", "NewsItem"] as const).map((type) => (
        <section key={type} className="mb-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-600">{TYPE_LABEL[type]}</h2>
          <table className="w-full table-fixed text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="w-64 py-1">Path</th>
                {data.languages.map((l) => (
                  <th key={l.locale}>{l.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups
                .filter((g) => g.type === type)
                .map((g) => (
                  <tr key={g.group} className="border-t border-slate-200 align-top">
                    <td className="truncate py-1.5 pr-2 font-mono text-xs text-slate-600">
                      {g.route}
                    </td>
                    {data.languages.map((l) => {
                      const item = g.items[l.locale];
                      const source = g.items.en ?? Object.values(g.items)[0];
                      return (
                        <td key={l.locale} className="py-1.5 pr-3">
                          {item ? (
                            <>
                              <Link
                                className="text-blue-700 hover:underline"
                                to={`/records/${type}/${encodeURIComponent(item.id)}`}
                              >
                                {item.title}
                              </Link>{" "}
                              {item.status === "outdated" && (
                                <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[11px] text-orange-800">
                                  outdated
                                </span>
                              )}{" "}
                              <DraftBadge kind={item.draft} />
                            </>
                          ) : source ? (
                            <Link
                              className="text-xs text-slate-400 hover:text-blue-700"
                              to={`/records/${type}/new?from=${encodeURIComponent(source.id)}&locale=${l.locale}`}
                            >
                              + Translate
                            </Link>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
