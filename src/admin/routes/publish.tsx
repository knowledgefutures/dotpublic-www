import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api, ApiError, type DraftSummary } from "../api.ts";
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

const keyOf = (r: { type: string; id: string }) => `${r.type}/${r.id}`;
const changes = (n: number) => `${n} change${n === 1 ? "" : "s"}`;

type Group = { key: string; type: string; id: string; label: string; drafts: DraftSummary[] };

/**
 * Drafts by what they're published with (a page and its sections), most recent first; a
 * page's own draft leads its sections.
 */
function grouped(drafts: DraftSummary[]): Group[] {
  const groups = new Map<string, Group>();
  for (const d of drafts) {
    const key = keyOf(d.group);
    const g = groups.get(key) ?? { key, ...d.group, drafts: [] };
    if (keyOf(d) === key) g.drafts.unshift(d);
    else g.drafts.push(d);
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** Drafts → the site. Nothing here goes to Underlay. */
export function Publish() {
  const qc = useQueryClient();
  const { data: o } = useQuery({ queryKey: ["overview"], queryFn: api.overview });
  const [note, setNote] = useState("");
  // What's left out, by group; a draft saved since the page loaded is in until unticked.
  const [left, setLeft] = useState<Set<string>>(new Set());
  const refresh = () => qc.invalidateQueries();
  const publish = useMutation({
    mutationFn: (only: string[]) => api.publish(note, only),
    onSuccess: () => (setNote(""), refresh()),
  });
  const discard = useMutation({
    mutationFn: (d: { type: string; id: string }) => api.discardDraft(d.type, d.id),
    onSuccess: refresh,
  });
  if (!o) return <p className="text-sm text-slate-500">Loading…</p>;
  const groups = grouped(o.drafts);
  const chosen = o.drafts.filter((d) => !left.has(keyOf(d.group)));
  const chosenKeys = new Set(chosen.map(keyOf));
  const problems = chosen.flatMap((d) => d.problems.map((p) => `${d.label}: ${p}`));
  const conflicts = o.conflicts.filter((k) => chosenKeys.has(k));
  const err = publish.error instanceof ApiError ? publish.error : null;
  const toggle = (key: string, on: boolean) =>
    setLeft((s) => {
      const next = new Set(s);
      if (on) next.delete(key);
      else next.add(key);
      return next;
    });
  const all = groups.every((g) => !left.has(g.key));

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
            o.drafts.length ? `${changes(o.drafts.length)} saved but not published` : undefined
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
                    <th className={`${th} w-10 pr-0`}>
                      <input
                        type="checkbox"
                        aria-label="Publish all"
                        checked={all}
                        onChange={(e) =>
                          setLeft(e.target.checked ? new Set() : new Set(groups.map((g) => g.key)))
                        }
                      />
                    </th>
                    <th className={th}>Record</th>
                    <th className={th}>Change</th>
                    <th className={th}>Saved</th>
                    <th className={th} />
                  </tr>
                </thead>
                {groups.map((g) => {
                  const on = !left.has(g.key);
                  const own = g.drafts.length === 1 && keyOf(g.drafts[0]!) === g.key;
                  const box = (
                    <td className={`${td} w-10 pr-0`}>
                      <input
                        type="checkbox"
                        aria-label={`Publish ${g.label}`}
                        checked={on}
                        onChange={(e) => toggle(g.key, e.target.checked)}
                      />
                    </td>
                  );
                  return (
                    <tbody key={g.key} className={on ? "" : "opacity-50"}>
                      {!own && (
                        <tr className="bg-slate-50/60">
                          {box}
                          <td className={td} colSpan={4}>
                            <Link
                              className="font-medium text-slate-900 hover:text-brand"
                              to={`/records/${g.type}/${encodeURIComponent(g.id)}`}
                            >
                              {g.label}
                            </Link>
                            <span className="ml-2 text-xs text-slate-500">
                              {changes(g.drafts.length)}
                            </span>
                            <p className="mt-0.5 font-mono text-xs text-slate-400">
                              {g.type}/{g.id}
                            </p>
                          </td>
                        </tr>
                      )}
                      {g.drafts.map((d) => (
                        <DraftRow
                          key={keyOf(d)}
                          d={d}
                          lead={own ? box : <td className={`${td} w-10 pr-0`} />}
                          label={!own && keyOf(d) === g.key ? "Page settings" : d.label}
                          nested={!own}
                          onDiscard={() => discard.mutate(d)}
                        />
                      ))}
                    </tbody>
                  );
                })}
              </table>
            </div>
          )}
        </Card>

        <Card title="Publish to the site">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              publish.mutate([...chosenKeys]);
            }}
          >
            <Notice tone="error" title="Fix these first" items={problems} />
            <Notice tone="warning" title="Changed underneath you" items={conflicts} />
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
              disabled={!chosen.length || !note.trim() || problems.length > 0}
              className="w-full"
            >
              {chosen.length === o.drafts.length
                ? `Publish ${changes(chosen.length)}`
                : `Publish ${chosen.length} of ${changes(o.drafts.length)}`}
            </Button>
            {chosen.length < o.drafts.length && chosen.length > 0 && (
              <p className="text-xs text-slate-500">
                The unticked {changes(o.drafts.length - chosen.length)}{" "}
                {o.drafts.length - chosen.length === 1 ? "stays a draft" : "stay as drafts"}.
              </p>
            )}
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

function DraftRow(p: {
  d: DraftSummary;
  lead: ReactNode;
  label: string;
  nested: boolean;
  onDiscard: () => void;
}) {
  const { d } = p;
  return (
    <tr className={row}>
      {p.lead}
      <td className={`${td} ${p.nested ? "pl-9" : ""}`}>
        <Link
          className={`${p.nested ? "" : "font-medium"} text-slate-900 hover:text-brand`}
          to={`/records/${d.type}/${encodeURIComponent(d.id)}`}
        >
          {p.label}
        </Link>
        {!p.nested && (
          <p className="mt-0.5 font-mono text-xs text-slate-400">
            {d.type}/{d.id}
          </p>
        )}
        {d.problems.length > 0 && (
          <p className="mt-1 text-xs text-red-700">{d.problems.length} problem(s) to fix</p>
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
          onClick={p.onDiscard}
        >
          <Trash2 className="size-4" />
        </button>
      </td>
    </tr>
  );
}
