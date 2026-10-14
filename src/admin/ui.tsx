// The few pieces every screen uses.

export const btn =
  "rounded border border-slate-300 bg-white px-3 py-1 text-sm hover:bg-slate-100 disabled:opacity-50";
export const btnPrimary =
  "rounded bg-slate-900 px-3 py-1 text-sm text-white hover:bg-slate-700 disabled:opacity-50";
export const btnDanger =
  "rounded border border-red-300 bg-white px-3 py-1 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50";

export function H1(p: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline gap-3">
      <h1 className="text-lg font-semibold">{p.children}</h1>
      {p.aside && <div className="ml-auto flex items-center gap-2">{p.aside}</div>}
    </div>
  );
}

const DRAFT: Record<string, string> = {
  new: "bg-emerald-100 text-emerald-800",
  change: "bg-amber-100 text-amber-900",
  delete: "bg-red-100 text-red-800",
};
const DRAFT_LABEL: Record<string, string> = { new: "new", change: "edited", delete: "to delete" };
export function DraftBadge(p: { kind: string | null | undefined }) {
  if (!p.kind) return null;
  return (
    <span className={`rounded px-1.5 py-0.5 text-[11px] ${DRAFT[p.kind]}`}>
      {DRAFT_LABEL[p.kind]}
    </span>
  );
}

export function Problems(p: { title?: string; items: string[] }) {
  if (!p.items.length) return null;
  return (
    <div className="mb-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">
      {p.title && <p className="font-semibold">{p.title}</p>}
      <ul className="ml-4 list-disc">
        {p.items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—";
