import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type User } from "../api.ts";
import { H1, when } from "../ui.tsx";

/** Who may edit. Anyone who signs in with KF Auth appears here with no access until an admin gives it. */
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
  return (
    <>
      <H1>Users</H1>
      <p className="mb-3 max-w-3xl text-sm text-slate-600">
        People sign in with KF Auth. Editors save drafts and publish; admins also manage this list.
        "Publishes as" is the Person named as editor on pages they publish.
      </p>
      {update.error && <p className="mb-2 text-sm text-red-700">{update.error.message}</p>}
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="py-1">Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Publishes as</th>
            <th>Last seen</th>
          </tr>
        </thead>
        <tbody>
          {users.data?.map((u) => (
            <tr key={u.id} className="border-t border-slate-200">
              <td className="py-1.5">{u.name}</td>
              <td className="text-slate-600">{u.email}</td>
              <td>
                <select
                  className="rounded border border-slate-300 px-1 py-0.5"
                  value={u.role}
                  onChange={(e) =>
                    update.mutate({ id: u.id, patch: { role: e.target.value as User["role"] } })
                  }
                >
                  <option value="none">No access</option>
                  <option value="editor">Editor</option>
                  <option value="admin">Admin</option>
                </select>
              </td>
              <td>
                <select
                  className="max-w-56 rounded border border-slate-300 px-1 py-0.5"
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
              <td className="text-slate-500">{when(u.lastSeenAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
