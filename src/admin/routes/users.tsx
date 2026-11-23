import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Trash2, UserPlus } from "lucide-react";
import { useState } from "react";
import { api, type Role } from "../api.ts";
import { ago, Badge, Button, Card, input, Notice, PageHeader, row, table, td, th } from "../ui.tsx";

/** The link that signs someone in with this address: KF Auth opens on its emailed-code form with it filled in. */
const inviteLink = (email: string) =>
  `${location.origin}/auth/login?returnTo=${encodeURIComponent("/admin/")}&login_hint=${encodeURIComponent(email)}`;

/** Who may edit. Add people by email; their entry is tied to their KF account when they first sign in. */
export function Users() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const users = useQuery({ queryKey: ["users"], queryFn: api.users });
  const people = useQuery({
    queryKey: ["records", "Person"],
    queryFn: () => api.records("Person"),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["users"] });
  const update = useMutation({
    mutationFn: (p: { id: string; patch: Parameters<typeof api.updateUser>[1] }) =>
      api.updateUser(p.id, p.patch),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.removeUser(id),
    onSuccess: refresh,
  });

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [personId, setPersonId] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () =>
      api.addUser({ email, name: name || undefined, role, personId: personId || null }),
    onSuccess: (u) => (setAdded(u.email), setEmail(""), setName(""), setPersonId(""), refresh()),
  });
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (address: string) => {
    await navigator.clipboard.writeText(inviteLink(address));
    setCopied(address);
    setTimeout(() => setCopied(null), 2000);
  };

  const select = `${input} w-auto py-1`;
  const error = update.error ?? remove.error;
  return (
    <>
      <PageHeader
        title="Users"
        description="Editors draft, publish and push; admins also choose when pushes happen and manage this list. “Publishes as” is the person named as editor on the pages they publish."
      />
      <div className="space-y-6">
        <Card
          title="Add a user"
          description="By email. When they sign in with that address, this is tied to their KF account; if they don't have one, signing in creates it."
        >
          <form
            className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              setAdded(null);
              add.mutate();
            }}
          >
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-900">Email</span>
              <input
                className={input}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.org"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-900">Name</span>
              <input
                className={input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Optional; their KF account's name replaces it"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-900">Role</span>
              <select
                className={input}
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
              >
                <option value="editor">Editor</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-900">Publishes as</span>
              <select
                className={input}
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
              >
                <option value="">Their name only</option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="primary" icon={UserPlus} busy={add.isPending}>
              Add user
            </Button>
            {add.error && (
              <div className="sm:col-span-2 lg:col-span-5">
                <Notice tone="error" title={add.error.message} />
              </div>
            )}
            {added && (
              <div className="sm:col-span-2 lg:col-span-5">
                <Notice tone="success" title={`Added ${added}`}>
                  Send them this sign-in link:
                  <button
                    type="button"
                    className="mt-2 flex w-full items-center gap-2 rounded-md bg-white/70 px-2 py-1.5 text-left font-mono text-xs break-all ring-1 ring-emerald-200 hover:bg-white"
                    onClick={() => copy(added)}
                  >
                    {copied === added ? (
                      <Check className="size-3.5 shrink-0" />
                    ) : (
                      <Copy className="size-3.5 shrink-0" />
                    )}
                    {inviteLink(added)}
                  </button>
                </Notice>
              </div>
            )}
          </form>
        </Card>

        <Card flush>
          {error && (
            <div className="px-5 pt-4">
              <Notice tone="error" title={error.message} />
            </div>
          )}
          <div className="overflow-x-auto">
            <table className={table}>
              <thead>
                <tr>
                  <th className={th}>Name</th>
                  <th className={th}>Role</th>
                  <th className={th}>Publishes as</th>
                  <th className={th}>Last seen</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {users.data?.map((u) => {
                  const invited = !u.sub && !u.lastSeenAt;
                  return (
                    <tr key={u.id} className={row}>
                      <td className={td}>
                        <p className="font-medium text-slate-900">{u.name}</p>
                        <p className="text-xs text-slate-500">{u.email}</p>
                      </td>
                      <td className={td}>
                        <select
                          className={`${select} min-w-32`}
                          value={u.role}
                          disabled={u.id === me.data?.id}
                          onChange={(e) =>
                            update.mutate({ id: u.id, patch: { role: e.target.value as Role } })
                          }
                        >
                          <option value="none">No access</option>
                          <option value="editor">Editor</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className={td}>
                        <select
                          className={`${select} min-w-40 max-w-56`}
                          value={u.personId ?? ""}
                          onChange={(e) =>
                            update.mutate({ id: u.id, patch: { personId: e.target.value || null } })
                          }
                        >
                          <option value="">Their name only</option>
                          {people.data?.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        {invited ? (
                          <div className="space-y-1">
                            <Badge tone="amber">Invited</Badge>
                            <button
                              className="flex items-center gap-1 text-xs font-medium text-brand hover:underline"
                              onClick={() => copy(u.email)}
                            >
                              {copied === u.email ? (
                                <Check className="size-3.5" />
                              ) : (
                                <Copy className="size-3.5" />
                              )}
                              {copied === u.email ? "Copied" : "Copy sign-in link"}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500">{ago(u.lastSeenAt)}</span>
                        )}
                      </td>
                      <td className={`${td} text-right`}>
                        {u.id !== me.data?.id && (
                          <button
                            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                            title="Remove"
                            onClick={() =>
                              confirm(
                                `Remove ${u.email}? They lose access; their past edits keep their name.`,
                              ) && remove.mutate(u.id)
                            }
                          >
                            <Trash2 className="size-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
