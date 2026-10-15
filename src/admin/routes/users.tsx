import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Role } from "../api.ts";
import { ago, Card, input, Notice, PageHeader, row, table, td, th } from "../ui.tsx";

/** Who may edit. Anyone who signs in with KF Auth appears here, with no access until an admin gives it. */
export function Users() {
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ["users"], queryFn: api.users });
  const people = useQuery({
    queryKey: ["records", "Person"],
    queryFn: () => api.records("Person"),
  });
  const update = useMutation({
    mutationFn: (p: { id: string; patch: Parameters<typeof api.updateUser>[1] }) =>
      api.updateUser(p.id, p.patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
  });
  const select = `${input} w-auto py-1`;
  return (
    <>
      <PageHeader
        title="Users"
        description="People sign in with their KF account. Editors draft, publish and push; admins also choose when pushes happen and manage this list. “Publishes as” is the person named as editor on the pages they publish."
      />
      {update.error && (
        <div className="mb-4">
          <Notice tone="error" title={update.error.message} />
        </div>
      )}
      <Card flush>
        <table className={table}>
          <thead>
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Role</th>
              <th className={th}>Publishes as</th>
              <th className={th}>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id} className={row}>
                <td className={td}>
                  <p className="font-medium text-slate-900">{u.name}</p>
                  <p className="text-xs text-slate-500">{u.email}</p>
                </td>
                <td className={td}>
                  <select
                    className={select}
                    value={u.role}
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
                    className={`${select} max-w-60`}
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
                <td className={`${td} whitespace-nowrap text-slate-500`}>{ago(u.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
