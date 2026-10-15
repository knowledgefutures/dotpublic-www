import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../api.ts";
import { ButtonLink, Card, DraftBadge, input, PageHeader, row, table, td, th } from "../ui.tsx";

const TITLES: Record<string, [string, string]> = {
  Person: [
    "People",
    "The team and advisors. Each person is one record, shown wherever they appear.",
  ],
  Organization: ["Organisations", "Partners, and the organisations the standards cite."],
  Instrument: [
    "Laws & standards",
    "The laws, regulations and technical standards the dotPublic Standards cite.",
  ],
  Asset: ["Images", "Every image, with its alt text in each language."],
  SiteSettings: [
    "Site settings",
    "Each language's navigation, footer, languages and interface labels.",
  ],
  Section: ["Sections", "Parts of pages."],
};

/** One type's records. Any type in the content model works here. */
export function RecordList() {
  const { type = "" } = useParams();
  const { data } = useQuery({ queryKey: ["records", type], queryFn: () => api.records(type) });
  const [q, setQ] = useState("");
  const rows = (data ?? []).filter(
    (r) => !q || `${r.label} ${r.id}`.toLowerCase().includes(q.toLowerCase()),
  );
  const [title, description] = TITLES[type] ?? [type, ""];
  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          type !== "SiteSettings" && (
            <ButtonLink to={`/records/${type}/new`} variant="primary" icon={Plus}>
              {type === "Asset" ? "Add image" : "New"}
            </ButtonLink>
          )
        }
      />
      <div className="relative mb-6 max-w-sm">
        <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
        <input
          className={`${input} pl-9`}
          placeholder={`Find in ${title.toLowerCase()}`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {type === "Asset" ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4">
          {rows.map((r) => (
            <li key={r.id}>
              <AssetTile id={r.id} label={r.label} draft={r.draft} />
            </li>
          ))}
        </ul>
      ) : (
        <Card flush>
          <table className={table}>
            <thead>
              <tr>
                <th className={th}>Name</th>
                {rows.some((r) => r.locale) && <th className={th}>Language</th>}
                <th className={`${th} text-right`}>Id</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={row}>
                  <td className={td}>
                    <Link
                      className="font-medium text-slate-900 hover:text-brand"
                      to={`/records/${type}/${encodeURIComponent(r.id)}`}
                    >
                      {r.label}
                    </Link>{" "}
                    <DraftBadge kind={r.draft} />
                  </td>
                  {rows.some((x) => x.locale) && (
                    <td className={`${td} text-slate-500`}>{r.locale}</td>
                  )}
                  <td className={`${td} text-right font-mono text-xs text-slate-400`}>{r.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-5 py-3 text-xs text-slate-500">
            {rows.length} of {data?.length ?? 0}
          </p>
        </Card>
      )}
    </>
  );
}

function AssetTile(p: { id: string; label: string; draft: string | null }) {
  const { data } = useQuery({
    queryKey: ["record", "Asset", p.id],
    queryFn: () => api.record("Asset", p.id),
  });
  const file = (
    (data?.draft?.data ?? data?.published) as { file?: { $file: string } } | undefined
  )?.file?.$file?.slice(7);
  return (
    <Link
      to={`/records/Asset/${encodeURIComponent(p.id)}`}
      className="group block overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-slate-300 hover:shadow"
    >
      <div className="aspect-square bg-slate-100">
        {file && (
          <img
            src={`/media/${file}/320.webp`}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
          />
        )}
      </div>
      <div className="flex items-start gap-2 p-2.5">
        <span className="line-clamp-2 flex-1 text-xs font-medium text-slate-700 group-hover:text-slate-900">
          {p.label}
        </span>
        <DraftBadge kind={p.draft} />
      </div>
    </Link>
  );
}
