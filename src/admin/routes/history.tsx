import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api.ts";
import { Badge, Card, PageHeader, row, table, td, th, when } from "../ui.tsx";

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
  "user-update": "Changed a user",
  "push-mode": "Changed when to push",
};

/** Every publish, every Underlay version, and everything done here. */
export function History() {
  const { data } = useQuery({ queryKey: ["history"], queryFn: api.history });
  const [tab, setTab] = useState<"publishes" | "activity">("publishes");
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  const tabs = [
    ["publishes", "Publishes"],
    ["activity", "Activity"],
  ] as const;
  return (
    <>
      <PageHeader
        title="History"
        description="Publishes to the site, with the Underlay version each went out in, and a log of everything done in this admin."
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
                <tr key={r.id} className={row}>
                  <td className={`${td} whitespace-nowrap text-slate-600`}>{when(r.createdAt)}</td>
                  <td className={`${td} text-slate-900`}>{r.note}</td>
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
