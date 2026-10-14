import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../api.ts";
import { DraftBadge, H1 } from "../ui.tsx";

const TITLES: Record<string, string> = {
  Person: "People",
  Organization: "Organisations",
  Instrument: "Instruments",
  Asset: "Images",
  SiteSettings: "Site settings",
  Section: "Sections",
  Page: "Pages",
  Standard: "Standards",
  NewsItem: "News",
};

/** One type's records. Any type in the content model works here. */
export function RecordList() {
  const { type = "" } = useParams();
  const { data } = useQuery({ queryKey: ["records", type], queryFn: () => api.records(type) });
  const [q, setQ] = useState("");
  const rows = (data ?? []).filter(
    (r) => !q || `${r.label} ${r.id}`.toLowerCase().includes(q.toLowerCase()),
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
              to={`/records/${type}/new`}
            >
              New
            </Link>
          </>
        }
      >
        {TITLES[type] ?? type}{" "}
        <span className="text-sm font-normal text-slate-400">{data?.length}</span>
      </H1>
      {type === "Asset" ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
          {rows.map((r) => (
            <li key={r.id}>
              <AssetTile id={r.id} label={r.label} draft={r.draft} />
            </li>
          ))}
        </ul>
      ) : (
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-200">
                <td className="py-1.5">
                  <Link
                    className="text-blue-700 hover:underline"
                    to={`/records/${type}/${encodeURIComponent(r.id)}`}
                  >
                    {r.label}
                  </Link>{" "}
                  <DraftBadge kind={r.draft} />
                </td>
                <td className="text-slate-500">{r.locale}</td>
                <td className="text-right font-mono text-xs text-slate-400">{r.id}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
      className="block rounded border border-slate-200 bg-white p-2 text-xs hover:border-slate-400"
    >
      <div className="mb-1 aspect-square overflow-hidden rounded bg-slate-100">
        {file && (
          <img
            src={`/media/${file}/240.webp`}
            alt=""
            className="h-full w-full object-contain"
            loading="lazy"
          />
        )}
      </div>
      <span className="line-clamp-2">{p.label}</span> <DraftBadge kind={p.draft} />
    </Link>
  );
}
