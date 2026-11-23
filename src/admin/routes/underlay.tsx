import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  CloudUpload,
  ExternalLink,
  Hand,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api, ApiError, type PushMode } from "../api.ts";
import {
  ago,
  Button,
  Card,
  ChangeBadge,
  Empty,
  input,
  Notice,
  PageHeader,
  row,
  table,
  td,
  th,
  when,
} from "../ui.tsx";

/** The site → the Underlay collection: what's waiting, pushing it, and when that happens. */
export function Underlay() {
  const qc = useQueryClient();
  const { data: o } = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const [note, setNote] = useState("");
  const refresh = () => qc.invalidateQueries();
  const push = useMutation({
    mutationFn: () => api.push(note || undefined),
    onSuccess: () => (setNote(""), refresh()),
  });
  const pull = useMutation({ mutationFn: api.sync, onSuccess: refresh });
  const mode = useMutation({ mutationFn: (m: PushMode) => api.setPushMode(m), onSuccess: refresh });
  if (!o) return <p className="text-sm text-slate-500">Loading…</p>;
  const admin = me.data?.role === "admin";
  const unpushed = o.releases.filter((r) => !r.semver);
  const err = push.error instanceof ApiError ? push.error : null;

  return (
    <>
      <PageHeader
        title="Underlay"
        description={
          <>
            The site's content is kept, versioned, in the Underlay collection{" "}
            <a
              className="font-medium text-brand hover:underline"
              href={o.collection.url}
              target="_blank"
              rel="noreferrer"
            >
              {o.collection.name}
            </a>
            . A push sends everything published since the last one, as one new version.
          </>
        }
        actions={
          <Button icon={RefreshCw} busy={pull.isPending} onClick={() => pull.mutate()}>
            Check Underlay
          </Button>
        }
      />
      {pull.data && (
        <div className="mb-6">
          <Notice
            tone={pull.data.conflicts.length ? "warning" : "success"}
            title={
              pull.data.versions
                ? `Pulled ${pull.data.versions} version(s) pushed from elsewhere.`
                : "Up to date with Underlay."
            }
            items={pull.data.conflicts}
          />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-6">
          <Card
            title="Waiting to push"
            description={
              o.pending.length
                ? `${o.pending.length} record${o.pending.length === 1 ? "" : "s"} published on the site but not in Underlay`
                : undefined
            }
            flush
          >
            {o.pending.length === 0 ? (
              <Empty icon={CheckCircle2} title="Underlay has everything">
                The collection matches what's published on the site.
              </Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className={table}>
                  <thead>
                    <tr>
                      <th className={th}>Record</th>
                      <th className={th}>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.pending.map((p) => (
                      <tr key={`${p.type}/${p.id}`} className={row}>
                        <td className={td}>
                          <Link
                            className="font-medium text-slate-900 hover:text-brand"
                            to={`/records/${p.type}/${encodeURIComponent(p.id)}`}
                          >
                            {p.label}
                          </Link>
                          <p className="mt-0.5 font-mono text-xs text-slate-400">
                            {p.type}/{p.id}
                          </p>
                        </td>
                        <td className={td}>
                          <ChangeBadge change={p.change} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          {unpushed.length > 0 && (
            <Card title="Publishes in the next push" flush>
              <ul className="divide-y divide-slate-100">
                {unpushed.map((r) => (
                  <li key={r.id} className="px-5 py-3 text-sm">
                    <p className="text-slate-900">{r.note}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {when(r.createdAt)}
                      {r.userName && ` · ${r.userName}`}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Push">
            <div className="space-y-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-slate-500">Collection</dt>
                <dd className="flex items-center gap-1.5 font-medium text-slate-900">
                  {o.head?.semver ?? "—"}
                  <a
                    href={o.collection.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-slate-400 hover:text-brand"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                </dd>
                <dt className="text-slate-500">Visibility</dt>
                <dd className="text-slate-900">{o.collection.visibility ?? "—"}</dd>
                <dt className="text-slate-500">Last push</dt>
                <dd className="text-slate-900">
                  {o.lastPush
                    ? `${o.lastPush.semver}, ${ago(o.lastPush.at)} by ${o.lastPush.by}`
                    : "None from this site yet"}
                </dd>
                <dt className="text-slate-500">Checked</dt>
                <dd className="text-slate-900">{ago(o.lastSync)}</dd>
              </dl>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-900">
                  Version note
                </span>
                <textarea
                  className={input}
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional. Defaults to the publish notes it includes."
                />
              </label>
              <Button
                variant="primary"
                icon={CloudUpload}
                busy={push.isPending}
                disabled={!o.pending.length}
                className="w-full"
                onClick={() => push.mutate()}
              >
                Push {o.pending.length || ""} change{o.pending.length === 1 ? "" : "s"} to Underlay
              </Button>
              {push.data && "semver" in push.data && (
                <Notice tone="success" title={`Pushed as ${push.data.semver}`} />
              )}
              {err && <Notice tone="error" title={err.message} items={err.details} />}
            </div>
          </Card>

          <Card title="When to push" description={admin ? undefined : "Admins choose this."}>
            <div className="space-y-2">
              {(
                [
                  [
                    "manual",
                    Hand,
                    "Manually",
                    "Nothing reaches Underlay until someone presses Push.",
                  ],
                  [
                    "daily",
                    CalendarClock,
                    "Every night",
                    "Whatever was published that day is pushed at 03:30 UTC.",
                  ],
                ] as const
              ).map(([m, Icon, title, text]) => (
                <button
                  key={m}
                  disabled={!admin || mode.isPending}
                  onClick={() => mode.mutate(m)}
                  className={`flex w-full items-start gap-3 rounded-lg border p-3 text-left transition ${o.pushMode === m ? "border-brand bg-brand/[0.04] ring-1 ring-brand" : "border-slate-200 hover:border-slate-300"} disabled:cursor-default`}
                >
                  <Icon
                    className={`mt-0.5 size-4 ${o.pushMode === m ? "text-brand" : "text-slate-400"}`}
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">{title}</span>
                    <span className="block text-xs text-slate-500">{text}</span>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
