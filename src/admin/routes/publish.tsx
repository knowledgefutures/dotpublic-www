import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api, ApiError } from "../api.ts";
import {
  ago,
  Button,
  Card,
  DraftBadge,
  Empty,
  input,
  Notice,
  PageHeader,
  row,
  table,
  td,
  th,
} from "../ui.tsx";

/** Drafts → the site. Nothing here goes to Underlay. */
export function Publish() {
  const qc = useQueryClient();
  const { data: o } = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const [note, setNote] = useState("");
  const refresh = () => qc.invalidateQueries();
  const publish = useMutation({
    mutationFn: () => api.publish(note),
    onSuccess: () => (setNote(""), refresh()),
  });
  const discard = useMutation({
    mutationFn: (d: { type: string; id: string }) => api.discardDraft(d.type, d.id),
    onSuccess: refresh,
  });
  if (!o) return <p className="text-sm text-slate-500">Loading…</p>;
  const problems = o.drafts.flatMap((d) => d.problems.map((p) => `${d.label}: ${p}`));
  const err = publish.error instanceof ApiError ? publish.error : null;

  return (
    <>
      <PageHeader
        title="Publish"
        description="Drafts appear on the site the moment they're published. Publishing doesn't change the Underlay collection; that happens when what's published is pushed."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <Card
          title="Drafts"
          description={
            o.drafts.length
              ? `${o.drafts.length} change${o.drafts.length === 1 ? "" : "s"} saved but not published`
              : undefined
          }
          flush
        >
          {o.drafts.length === 0 ? (
            <Empty icon={Send} title="No drafts">
              Saved edits show up here until they're published.
            </Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className={table}>
                <thead>
                  <tr>
                    <th className={th}>Record</th>
                    <th className={th}>Change</th>
                    <th className={th}>Saved</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {o.drafts.map((d) => (
                    <tr key={`${d.type}/${d.id}`} className={row}>
                      <td className={td}>
                        <Link
                          className="font-medium text-slate-900 hover:text-brand"
                          to={`/records/${d.type}/${encodeURIComponent(d.id)}`}
                        >
                          {d.label}
                        </Link>
                        <p className="mt-0.5 font-mono text-xs text-slate-400">
                          {d.type}/{d.id}
                        </p>
                        {d.problems.length > 0 && (
                          <p className="mt-1 text-xs text-red-700">
                            {d.problems.length} problem(s) to fix
                          </p>
                        )}
                      </td>
                      <td className={td}>
                        <DraftBadge kind={d.kind} />
                      </td>
                      <td className={`${td} whitespace-nowrap text-slate-600`}>
                        {d.updatedBy}
                        <p className="text-xs text-slate-400">{ago(d.updatedAt)}</p>
                      </td>
                      <td className={`${td} text-right`}>
                        <button
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                          title="Discard this draft"
                          onClick={() => discard.mutate(d)}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Publish to the site">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              publish.mutate();
            }}
          >
            <Notice tone="error" title="Fix these first" items={problems} />
            <Notice tone="warning" title="Changed underneath you" items={o.conflicts} />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-900">
                Why these changes?
              </span>
              <textarea
                className={input}
                rows={4}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Updated the advisors list"
                required
              />
              <span className="mt-1.5 block text-xs text-slate-500">
                Shown on each changed page's history, and on its provenance line.
              </span>
            </label>
            <Button
              type="submit"
              variant="primary"
              icon={Send}
              busy={publish.isPending}
              disabled={!o.drafts.length || !note.trim() || problems.length > 0}
              className="w-full"
            >
              Publish {o.drafts.length || ""} change{o.drafts.length === 1 ? "" : "s"}
            </Button>
            {publish.data && (
              <Notice tone="success" title="Published">
                The site shows it now.{" "}
                <Link className="font-medium underline" to="/underlay">
                  It goes to Underlay with the next push.
                </Link>
              </Notice>
            )}
            {err && <Notice tone="error" title={err.message} items={err.details} />}
          </form>
        </Card>
      </div>
    </>
  );
}
