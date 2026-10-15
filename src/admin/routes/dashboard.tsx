import { useQuery } from "@tanstack/react-query";
import { CloudUpload, FileText, PencilLine, Send } from "lucide-react";
import { Link } from "react-router";
import { api } from "../api.ts";
import { ago, Badge, ButtonLink, Card, Empty, PageHeader, Stat, when } from "../ui.tsx";

/** Where things stand: what's drafted, what's on the site but not in Underlay, and what changed lately. */
export function Dashboard() {
  const { data: o } = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  if (!o) return <p className="text-sm text-slate-500">Loading…</p>;
  const first = me.data?.name.split(" ")[0];
  return (
    <>
      <PageHeader
        title={first ? `Hello, ${first}` : "Overview"}
        description="Edits are saved as drafts. Publishing puts them on the site; pushing sends what's published to the Underlay collection, as a new version."
        actions={
          <ButtonLink to="/pages" variant="primary" icon={PencilLine}>
            Edit pages
          </ButtonLink>
        }
      />
      <div className="mb-8 grid gap-4 md:grid-cols-3">
        <Stat
          to="/publish"
          icon={Send}
          tone={o.drafts.length ? "amber" : "default"}
          label="Drafts waiting to publish"
          value={o.drafts.length}
          hint={
            o.drafts.length
              ? `Latest by ${o.drafts[0]!.updatedBy}, ${ago(o.drafts[0]!.updatedAt)}`
              : "Everything saved is on the site"
          }
        />
        <Stat
          to="/underlay"
          icon={CloudUpload}
          tone={o.pending.length ? "blue" : "green"}
          label="Published, not yet in Underlay"
          value={o.pending.length}
          hint={o.pushMode === "daily" ? "Pushed nightly" : "Pushed manually"}
        />
        <Stat
          icon={FileText}
          label="Underlay collection"
          value={o.head?.semver ?? "—"}
          hint={`${o.collection.name} · ${o.collection.visibility ?? ""}`}
        />
      </div>
      <Card
        title="Recent publishes"
        description="Each publish is listed with its note, and the Underlay version it went out in."
        actions={
          <Link className="text-sm font-medium text-brand hover:underline" to="/history">
            All history
          </Link>
        }
        flush
      >
        {o.releases.length === 0 ? (
          <Empty icon={Send} title="Nothing published yet" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {o.releases.map((r) => (
              <li key={r.id} className="flex items-start gap-4 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-900">
                    {r.note ?? <span className="text-slate-400">No note</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {when(r.createdAt)}
                    {r.userName && ` · ${r.userName}`}
                  </p>
                </div>
                {r.semver ? (
                  <Badge tone="blue">{r.semver}</Badge>
                ) : (
                  <Badge tone="amber">Not in Underlay yet</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
