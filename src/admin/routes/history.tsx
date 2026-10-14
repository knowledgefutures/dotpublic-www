import { useQuery } from "@tanstack/react-query";
import { api } from "../api.ts";
import { H1, when } from "../ui.tsx";

/** Every version of the collection, and everything done here. */
export function History() {
  const { data } = useQuery({ queryKey: ["history"], queryFn: api.history });
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section>
        <H1>Versions</H1>
        <table className="w-full text-sm">
          <tbody>
            {data.versions.map((v) => (
              <tr key={v.semver} className="border-t border-slate-200 align-top">
                <td className="py-1.5 pr-3 font-mono text-xs">{v.semver}</td>
                <td className="pr-3 whitespace-nowrap text-slate-500">{when(v.createdAt)}</td>
                <td className="text-slate-700">{v.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <H1>Activity</H1>
        <table className="w-full text-sm">
          <tbody>
            {data.audit.map((a) => (
              <tr key={a.id} className="border-t border-slate-200 align-top">
                <td className="py-1.5 pr-3 whitespace-nowrap text-slate-500">{when(a.at)}</td>
                <td className="pr-3">{a.user ?? "system"}</td>
                <td className="pr-3">{a.action}</td>
                <td className="font-mono text-xs break-all text-slate-500">
                  {a.detail ? JSON.stringify(a.detail) : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
