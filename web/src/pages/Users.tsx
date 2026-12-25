import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { api, ApiError, messageOf, type User } from "../api";
import { useAuth } from "../Shell";
import { Dialog, Field, Notice, useTitle, when } from "../ui";

export default function Users() {
  useTitle("Users");
  const me = useAuth().data?.user, client = useQueryClient();
  const list = useQuery({ queryKey: ["users"], queryFn: () => api<User[]>("/admin/users") });
  const [open, setOpen] = useState(false), [form, setForm] = useState({ email: "", role: "primary" });
  const refresh = () => client.invalidateQueries({ queryKey: ["users"] });
  const create = useMutation({ mutationFn: () => api<User & { temporary_password: string }>("/admin/users", "POST", form), onSuccess: refresh });
  const patch = useMutation({ mutationFn: ({ id, ...body }: { id: string; active?: boolean; role?: string }) => api(`/admin/users/${id}`, "PATCH", body), onSettled: refresh });
  const close = () => { setOpen(false); create.reset(); setForm({ email: "", role: "primary" }); };
  if (list.error) return <Notice tone="bad">{messageOf(list.error)}</Notice>;
  return (
    <div className="page">
      <div className="head"><div><h1>Users</h1><p>Everyone sees only their own searches. Administrators can open all of them.</p></div><button className="btn btn-primary" onClick={() => setOpen(true)}><UserPlus />Add user</button></div>
      {patch.error && <div style={{ marginBottom: 20 }}><Notice tone="bad">{messageOf(patch.error)}</Notice></div>}
      <div className="panel table-wrap"><table>
        <caption className="sr">Accounts</caption>
        <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Added</th><th scope="col">Access</th></tr></thead>
        <tbody>{list.data?.map((u) => <tr key={u.user_id}>
          <td>{u.email}{u.user_id === me?.user_id && <span className="muted"> (you)</span>}</td>
          <td><select className="input" style={{ width: "auto" }} aria-label={`Role for ${u.email}`} value={u.role} disabled={u.user_id === me?.user_id || patch.isPending} onChange={(e) => patch.mutate({ id: u.user_id, role: e.target.value })}>
            <option value="primary">User</option><option value="admin">Administrator</option></select></td>
          <td className="num muted nowrap">{when(u.created_at)}</td>
          <td>{u.user_id === me?.user_id ? "Active" : <button className="btn btn-plain" disabled={patch.isPending} onClick={() => patch.mutate({ id: u.user_id, active: !u.active })}>{u.active ? "Disable" : "Enable"}</button>}</td>
        </tr>)}</tbody>
      </table></div>
      <Dialog open={open} onClose={close} title={create.data ? "User added" : "Add user"}>
        {create.data ? <>
          <p className="muted">Give this password to {create.data.email}. It is shown only once. They can change it after signing in.</p>
          <p className="evidence" style={{ marginTop: 14, fontSize: 16, userSelect: "all" }}>{create.data.temporary_password}</p>
          <div className="actions"><button className="btn btn-primary" onClick={close}>Done</button></div>
        </> : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field id="u-email" label="Email" error={create.error instanceof ApiError ? create.error.fields.email : undefined}>{(p) => <input {...p} className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
            <Field id="u-role" label="Role">{(p) => <select {...p} className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="primary">User</option><option value="admin">Administrator</option></select>}</Field>
            {create.error && <Notice tone="bad">{messageOf(create.error)}</Notice>}
            <div className="actions" style={{ marginTop: 0 }}><button type="button" className="btn btn-plain" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={create.isPending}>Add user</button></div>
          </form>)}
      </Dialog>
    </div>
  );
}
