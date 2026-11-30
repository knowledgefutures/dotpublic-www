import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Undo2 } from "lucide-react";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import { api, ApiError, type Release, type ReleaseDetail } from "../api.ts";
import {
  Badge,
  Button,
  Card,
  ChangeBadge,
  input,
  Notice,
  PageHeader,
  row,
  table,
  td,
  th,
  when,
} from "../ui.tsx";

const ACTIONS: Record<string, string> = {
  publish: "Published to the site",
  push: "Pushed to Underlay",
  "push (nightly)": "Pushed to Underlay (nightly)",
  pull: "Checked Underlay",
  "pull (nightly)": "Checked Underlay (nightly)",
  "draft-save": "Saved a draft",
  "draft-delete": "Marked for deletion",
  "draft-discard": "Discarded a draft",
  "sign-in": "Signed in",
  "user-add": "Added a user",
  "user-update": "Changed a user",
  "user-remove": "Removed a user",
  "user-invite": "Sent an invitation",
  "user-invite-revoke": "Withdrew an invitation",
  "push-mode": "Changed when to push",
  undo: "Undid a publish",
  unpublish: "Took a page off the site",
};

/** Every publish, every Underlay version, and everything done here. */
export function History() {
  const { data } = useQuery({ queryKey: ["history"], queryFn: api.history });
  const [tab, setTab] = useState<"publishes" | "activity">("publishes");
  const [open, setOpen] = useState<number | null>(null);
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const tabs = [
    ["publishes", "Publishes"],
    ["activity", "Activity"],
  ] as const;
  return (
    <>
      <PageHeader
        title="History"
        description="Publishes to the site, with the Underlay version each went out in, and a log of everything done in this admin. Open a publish to see what it changed, or to undo it."
      />
      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === k ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "publishes" ? (
        <Card flush className="overflow-x-auto">
          <table className={table}>
            <thead>
              <tr>
                <th className={th}>When</th>
                <th className={th}>Note</th>
                <th className={th}>By</th>
                <th className={th}>Underlay</th>
              </tr>
            </thead>
            <tbody>
              {data.releases.map((r) => (
                <Fragment key={r.id}>
                  <tr
                    className={`${row} cursor-pointer`}
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                  >
                    <td className={`${td} whitespace-nowrap text-slate-600`}>
                      <span className="inline-flex items-center gap-1.5">
                        {open === r.id ? (
                          <ChevronDown className="size-4 text-slate-400" />
                        ) : (
                          <ChevronRight className="size-4 text-slate-400" />
                        )}
                        {when(r.createdAt)}
                      </span>
                    </td>
                    <td className={`${td} text-slate-900`}>
                      <button
                        className="text-left"
                        aria-expanded={open === r.id}
                        onClick={(e) => (e.stopPropagation(), setOpen(open === r.id ? null : r.id))}
                      >
                        {r.note}
                      </button>
                    </td>
                    <td className={`${td} whitespace-nowrap text-slate-600`}>
                      {r.userName ?? "Pushed elsewhere"}
                    </td>
                    <td className={td}>
                      {r.semver ? (
                        <Badge tone="blue">{r.semver}</Badge>
                      ) : (
                        <Badge tone="amber">Not yet</Badge>
                      )}
                    </td>
                  </tr>
                  {open === r.id && (
                    <tr>
                      <td
                        colSpan={4}
                        className="border-b border-slate-200 bg-slate-50/60 px-5 py-4"
                      >
                        <ReleaseChanges release={r} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <Card flush className="overflow-x-auto">
          <table className={table}>
            <thead>
              <tr>
                <th className={th}>When</th>
                <th className={th}>Who</th>
                <th className={th}>What</th>
                <th className={th}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {data.audit.map((a) => (
                <tr key={a.id} className={row}>
                  <td className={`${td} whitespace-nowrap text-slate-600`}>{when(a.at)}</td>
                  <td className={`${td} whitespace-nowrap`}>{a.user ?? "System"}</td>
                  <td className={`${td} whitespace-nowrap`}>{ACTIONS[a.action] ?? a.action}</td>
                  <td className={`${td} w-full max-w-0 font-mono text-xs text-slate-500`}>
                    {/* A table ignores a cell's max-width, so the cell takes what's left of the
                        row (w-full max-w-0) and the text is cut inside it. */}
                    <div className="truncate" title={a.detail ? JSON.stringify(a.detail) : ""}>
                      {a.detail
                        ? Object.entries(a.detail)
                            .map(
                              ([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`,
                            )
                            .join(" · ")
                        : ""}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

type Group = ReleaseDetail["groups"][number];

/** What a publish changed, by page, each with a way to undo it. */
function ReleaseChanges(p: { release: Release }) {
  const { data, error } = useQuery({
    queryKey: ["release", p.release.id],
    queryFn: () => api.release(p.release.id),
  });
  if (error) return <Notice tone="error" title={(error as Error).message} />;
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!data.groups.length) return <p className="text-sm text-slate-500">No changes.</p>;
  return (
    <ul className="space-y-2">
      {data.groups.map((g) => (
        <GroupRow key={g.key} release={data} group={g} />
      ))}
    </ul>
  );
}

const allAdded = (g: Group) => g.changes.every((c) => c.change === "added");

function GroupRow(p: { release: ReleaseDetail; group: Group }) {
  const { release, group: g } = p;
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(
    allAdded(g) ? `Unpublished ${g.label}` : `Undid "${release.note ?? ""}" for ${g.label}`,
  );
  const undo = useMutation({
    mutationFn: () =>
      api.undo(
        release.id,
        g.changes.map((c) => `${c.type}/${c.id}`),
        note,
      ),
    onSuccess: () => (setAsking(false), qc.invalidateQueries()),
  });
  const later = [...new Set(g.changes.flatMap((c) => (c.later ? [c.later] : [])))];
  const err = undo.error instanceof ApiError ? undo.error : null;
  const own = g.changes.length === 1 && `${g.changes[0]!.type}/${g.changes[0]!.id}` === g.key;
  return (
    <li className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <Link
            className="font-medium text-slate-900 hover:text-brand"
            to={`/records/${g.type}/${encodeURIComponent(g.id)}`}
          >
            {g.label}
          </Link>
          {own ? (
            <span className="ml-2">
              <ChangeBadge change={g.changes[0]!.change} />
            </span>
          ) : (
            <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
              {g.changes.map((c) => (
                <li key={`${c.type}/${c.id}`} className="flex items-center gap-2">
                  <ChangeBadge change={c.change} />
                  {`${c.type}/${c.id}` === g.key ? "Page settings" : c.label}
                </li>
              ))}
            </ul>
          )}
        </div>
        {!asking && !undo.isSuccess && (
          <Button
            icon={Undo2}
            disabled={later.length > 0}
            title={later.length ? "Changed again by a later publish: undo that one first" : ""}
            onClick={() => setAsking(true)}
          >
            {allAdded(g) ? "Unpublish" : "Undo"}
          </Button>
        )}
      </div>
      {later.length > 0 && !undo.isSuccess && (
        <p className="mt-2 text-xs text-slate-500">
          Changed again by a later publish. Undo that one first.
        </p>
      )}
      {asking && (
        <form
          className="mt-3 space-y-3 border-t border-slate-100 pt-3"
          onSubmit={(e) => (e.preventDefault(), undo.mutate())}
        >
          <p className="text-sm text-slate-600">
            {allAdded(g)
              ? "Takes it off the site. Its content stays as a draft, to publish again when it's ready."
              : "Puts the site back as it was before this publish. What this publish changed stays as a draft."}{" "}
            {release.semver
              ? `This publish went to Underlay in ${release.semver}, so the next push sends the undo too.`
              : "This publish hasn't been pushed, so it never reaches Underlay."}
          </p>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-900">Why?</span>
            <input
              className={input}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              required
            />
          </label>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" icon={Undo2} busy={undo.isPending}>
              {allAdded(g) ? "Unpublish" : "Undo"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
          {err && <Notice tone="error" title={err.message} items={err.details} />}
        </form>
      )}
      {undo.isSuccess && (
        <div className="mt-3">
          <Notice tone="success" title="Done">
            The site shows it as it was. What came off is a draft again, on the{" "}
            <Link className="font-medium underline" to="/publish">
              Publish
            </Link>{" "}
            screen.
          </Notice>
        </div>
      )}
    </li>
  );
}
