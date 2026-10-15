import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { api, type Json, type RecordRow } from "../api.ts";
import { Sortable, thumb, Thumb, useRecords } from "../controls.tsx";
import {
  ButtonLink,
  Card,
  DraftBadge,
  input,
  Notice,
  PageHeader,
  row,
  table,
  td,
  th,
} from "../ui.tsx";
import { groupName } from "./entity.tsx";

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
      {type === "Person" && !q ? (
        <PeopleByGroup rows={data ?? []} />
      ) : type === "Asset" ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4">
          {rows.map((r) => (
            <li key={r.id}>
              <AssetTile row={r} />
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

function AssetTile(p: { row: RecordRow }) {
  const src = thumb(p.row.data, 320);
  return (
    <Link
      to={`/records/Asset/${encodeURIComponent(p.row.id)}`}
      className="group block overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-slate-300 hover:shadow"
    >
      <div className="aspect-square bg-slate-100">
        {src && <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />}
      </div>
      <div className="flex items-start gap-2 p-2.5">
        <span className="line-clamp-2 flex-1 text-xs font-medium text-slate-700 group-hover:text-slate-900">
          {p.row.label}
        </span>
        <DraftBadge kind={p.row.draft} />
      </div>
    </Link>
  );
}

/** People as the People page lists them: by group, each group in order, dragged to reorder. */
function PeopleByGroup(p: { rows: RecordRow[] }) {
  const qc = useQueryClient();
  const assets = useRecords("Asset");
  const [error, setError] = useState<string | null>(null);
  const orderIn = (r: RecordRow, g: string) =>
    (r.data?.groups ?? []).find((x: Json) => x.group === g)?.order ?? 0;
  const groups = [
    ...new Set(p.rows.flatMap((r) => (r.data?.groups ?? []).map((x: Json) => x.group as string))),
  ];
  const ungrouped = p.rows.filter((r) => !r.data?.groups?.length);
  const reorder = async (g: string, people: RecordRow[]) => {
    const writes = people.flatMap((r, i) =>
      orderIn(r, g) === i
        ? []
        : [
            {
              type: "Person",
              id: r.id,
              data: {
                ...r.data,
                groups: r.data.groups.map((x: Json) => (x.group === g ? { ...x, order: i } : x)),
              },
            },
          ],
    );
    // Show the new order at once; the save follows.
    qc.setQueryData<RecordRow[]>(["records", "Person"], (old) =>
      old?.map((r) => {
        const w = writes.find((x) => x.id === r.id);
        return w ? { ...r, data: w.data, draft: r.draft ?? "change" } : r;
      }),
    );
    try {
      setError(null);
      await api.saveDrafts(writes);
    } catch (e) {
      setError((e as Error).message);
    }
    await qc.invalidateQueries();
  };
  const row = (r: RecordRow, handle?: ReactNode) => (
    <div className="flex items-center gap-3 px-3 py-2">
      {handle}
      <Thumb asset={assets.byId.get(r.data?.photo)?.data} className="size-9 rounded-full" />
      <Link
        to={`/records/Person/${encodeURIComponent(r.id)}`}
        className="min-w-0 flex-1 text-sm hover:text-brand"
      >
        <span className="font-medium text-slate-900">{r.label}</span>{" "}
        <span className="text-slate-500">{r.data?.role?.en}</span>
      </Link>
      <DraftBadge kind={r.draft} />
    </div>
  );
  return (
    <div className="space-y-6">
      {error && <Notice tone="error" title={error} />}
      {groups.map((g) => {
        const people = p.rows
          .filter((r) => r.data?.groups?.some((x: Json) => x.group === g))
          .sort((a, b) => orderIn(a, g) - orderIn(b, g));
        return (
          <Card
            key={g}
            title={groupName(g)}
            description={`${people.length} · drag to change the order on the site`}
            flush
          >
            <Sortable
              items={people}
              keyOf={(r) => r.id}
              onReorder={(next) => void reorder(g, next)}
              className="divide-y divide-slate-100"
              render={(r, _i, handle) => row(r, handle)}
            />
          </Card>
        );
      })}
      {ungrouped.length > 0 && (
        <Card
          title="In no group"
          description="Not listed on the People page; shown where pages name them."
          flush
        >
          <ul className="divide-y divide-slate-100">
            {ungrouped.map((r) => (
              <li key={r.id}>{row(r)}</li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
