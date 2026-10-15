import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api.ts";
import { Badge, ButtonLink, Card, DraftBadge, input, PageHeader, row, td, th } from "../ui.tsx";

const SECTIONS = [
  ["Page", "Pages"],
  ["Standard", "Standards"],
  ["NewsItem", "News"],
] as const;

/** Every page, standard and news item, each language side by side. */
export function Pages() {
  const { data } = useQuery({ queryKey: ["pages"], queryFn: api.pages });
  const [q, setQ] = useState("");
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const match = (s: string) => s.toLowerCase().includes(q.toLowerCase());
  const groups = data.groups.filter(
    (g) => !q || match(g.route) || Object.values(g.items).some((i) => match(i.title)),
  );
  return (
    <>
      <PageHeader
        title="Pages"
        description="Every page in every language. A missing translation can be started from the English page."
        actions={
          <>
            <ButtonLink to="/records/NewsItem/new" icon={Plus}>
              New story
            </ButtonLink>
            <ButtonLink to="/records/Page/new" variant="primary" icon={Plus}>
              New page
            </ButtonLink>
          </>
        }
      />
      <div className="relative mb-6 max-w-sm">
        <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
        <input
          className={`${input} pl-9`}
          placeholder="Find a page"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="space-y-6">
        {SECTIONS.map(([type, title]) => {
          const rows = groups.filter((g) => g.type === type);
          if (!rows.length) return null;
          return (
            <Card
              key={type}
              title={title}
              description={`${rows.length} ${rows.length === 1 ? "item" : title.toLowerCase()}`}
              flush
            >
              <table className="w-full table-fixed text-sm">
                <thead>
                  <tr>
                    <th className={`${th} w-60`}>Path</th>
                    {data.languages.map((l) => (
                      <th key={l.locale} className={th}>
                        {l.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((g) => {
                    const source = g.items.en ?? Object.values(g.items)[0];
                    return (
                      <tr key={g.group} className={row}>
                        <td
                          className={`${td} truncate font-mono text-xs text-slate-500`}
                          title={g.route}
                        >
                          {g.route}
                        </td>
                        {data.languages.map((l) => {
                          const item = g.items[l.locale];
                          return (
                            <td key={l.locale} className={td}>
                              {item ? (
                                <div className="space-y-1">
                                  <Link
                                    className="line-clamp-2 font-medium text-slate-900 hover:text-brand"
                                    to={`/records/${type}/${encodeURIComponent(item.id)}`}
                                  >
                                    {item.title}
                                  </Link>
                                  <div className="flex flex-wrap gap-1">
                                    {item.status === "outdated" && (
                                      <Badge tone="orange">Outdated translation</Badge>
                                    )}
                                    <DraftBadge kind={item.draft} />
                                  </div>
                                </div>
                              ) : source ? (
                                <Link
                                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-brand"
                                  to={`/records/${type}/new?from=${encodeURIComponent(source.id)}&locale=${l.locale}`}
                                >
                                  <Plus className="size-3.5" /> Translate
                                </Link>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          );
        })}
      </div>
    </>
  );
}
