import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api, ApiError } from "../api.ts";
import { btn, btnPrimary, DraftBadge, H1, Problems, when } from "../ui.tsx";

/** What's waiting to be published, and publishing it. */
export function Dashboard() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const [note, setNote] = useState("");
  const refresh = () => qc.invalidateQueries();
  const publish = useMutation({
    mutationFn: () => api.publish(note),
    onSuccess: () => (setNote(""), refresh()),
  });
  const sync = useMutation({ mutationFn: api.sync, onSuccess: refresh });
  const discard = useMutation({
    mutationFn: (d: { type: string; id: string }) => api.discardDraft(d.type, d.id),
    onSuccess: refresh,
  });
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const problems = data.drafts.flatMap((d) => d.problems.map((p) => `${d.type}/${d.id}: ${p}`));
  const publishError = publish.error instanceof ApiError ? publish.error : null;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <section>
        <H1>Unpublished changes</H1>
        {data.drafts.length === 0 ? (
          <p className="text-sm text-slate-500">
            Nothing waiting. Edits are saved as drafts and appear here until they're published.
          </p>
        ) : (
          <>
            <table className="mb-4 w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-1">Record</th>
                  <th />
                  <th>By</th>
                  <th>Saved</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.drafts.map((d) => (
                  <tr key={`${d.type}/${d.id}`} className="border-t border-slate-200">
                    <td className="py-1.5">
                      <Link
                        className="text-blue-700 hover:underline"
                        to={`/records/${d.type}/${encodeURIComponent(d.id)}`}
                      >
                        {d.label}
                      </Link>{" "}
                      <span className="text-xs text-slate-400">
                        {d.type} {d.id}
                      </span>
                    </td>
                    <td>
                      <DraftBadge kind={d.kind} />{" "}
                      {d.problems.length > 0 && (
                        <span className="text-xs text-red-700">{d.problems.length} problem(s)</span>
                      )}
                    </td>
                    <td className="text-slate-600">{d.updatedBy}</td>
                    <td className="text-slate-600">{when(d.updatedAt)}</td>
                    <td className="text-right">
                      <button
                        className="text-xs text-slate-500 hover:text-red-700"
                        onClick={() => discard.mutate(d)}
                      >
                        Discard
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Problems title="Fix these before publishing" items={problems} />
            <Problems
              title="Changed on Underlay since they were edited here"
              items={data.conflicts}
            />
            <form
              className="rounded border border-slate-200 bg-white p-3"
              onSubmit={(e) => {
                e.preventDefault();
                publish.mutate();
              }}
            >
              <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="note">
                Why these changes?{" "}
                <span className="font-normal text-slate-500">
                  Shown on each page's history, and as the version's note on Underlay.
                </span>
              </label>
              <textarea
                id="note"
                className="mb-2 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required
              />
              <div className="flex items-center gap-3">
                <button
                  className={btnPrimary}
                  disabled={!note.trim() || publish.isPending || problems.length > 0}
                >
                  {publish.isPending
                    ? "Publishing…"
                    : `Publish ${data.drafts.length} change${data.drafts.length === 1 ? "" : "s"}`}
                </button>
                <span className="text-xs text-slate-500">
                  Creates a new version of {data.collection.name} on Underlay; the site updates at
                  once.
                </span>
              </div>
              {publish.data && (
                <p className="mt-2 text-sm text-emerald-700">Published {publish.data.semver}.</p>
              )}
              {publishError && (
                <Problems title={publishError.message} items={publishError.details} />
              )}
            </form>
          </>
        )}
      </section>
      <aside className="space-y-6 text-sm">
        <div>
          <h2 className="mb-1 font-semibold">Published</h2>
          <p>
            <a
              className="text-blue-700 hover:underline"
              href={data.collection.url}
              target="_blank"
              rel="noreferrer"
            >
              {data.collection.name}
            </a>{" "}
            {data.head?.semver}{" "}
            <span className="text-slate-500">({data.collection.visibility ?? "?"})</span>
          </p>
          <p className="text-slate-500">Last checked against Underlay {when(data.lastSync)}</p>
          <button className={`${btn} mt-2`} onClick={() => sync.mutate()} disabled={sync.isPending}>
            {sync.isPending ? "Checking…" : "Check Underlay now"}
          </button>
          {sync.data && (
            <p className="mt-1 text-xs text-slate-500">
              {sync.data.versions ? `Pulled ${sync.data.versions} version(s).` : "Up to date."}
            </p>
          )}
        </div>
        <div>
          <h2 className="mb-1 font-semibold">Recent versions</h2>
          <ul className="space-y-1.5">
            {data.versions.map((v) => (
              <li key={v.semver}>
                <span className="font-mono text-xs">{v.semver}</span>{" "}
                <span className="text-slate-500">{when(v.createdAt)}</span>
                <p className="text-xs text-slate-600">{v.message}</p>
              </li>
            ))}
          </ul>
          <Link className="text-xs text-blue-700 hover:underline" to="/history">
            All history
          </Link>
        </div>
      </aside>
    </div>
  );
}
