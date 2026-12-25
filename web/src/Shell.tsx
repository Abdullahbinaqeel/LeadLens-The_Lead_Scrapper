import { Suspense, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, LayoutDashboard, LifeBuoy, LogOut, Moon, Plus, Sun, UsersRound } from "lucide-react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { api, ApiError, messageOf, type AuthState } from "./api";
import { Dialog, Field, Loading, Logo, Notice } from "./ui";

export const useAuth = () => useQuery({ queryKey: ["auth"], queryFn: () => api<AuthState>("/auth/state"), staleTime: 60_000 });

export function ThemeButton() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("leadlens-theme", next); } catch { /* storage may be off */ }
    setDark(!dark);
  };
  const label = dark ? "Use light theme" : "Use dark theme";
  return <button className="icon-btn" onClick={flip} aria-label={label} title={label}>{dark ? <Sun /> : <Moon />}</button>;
}

function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form, setForm] = useState({ current_password: "", new_password: "" });
  const close = () => { save.reset(); setForm({ current_password: "", new_password: "" }); onClose(); };
  const save = useMutation({ mutationFn: () => api("/auth/password", "POST", form) });
  const fields = save.error instanceof ApiError ? save.error.fields : {};
  return (
    <Dialog open={open} onClose={close} title="Change password">
      {save.isSuccess ? <>
        <p className="muted">Your password was changed. Other devices were signed out.</p>
        <div className="actions"><button className="btn btn-primary" onClick={close}>Done</button></div>
      </> : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field id="cur" label="Current password">{(p) => <input {...p} className="input" type="password" autoComplete="current-password" required
            value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} />}</Field>
          <Field id="new" label="New password" hint="At least 10 characters" error={fields.new_password}>{(p) => <input {...p} className="input" type="password" autoComplete="new-password" minLength={10} required
            value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} />}</Field>
          {save.error && <Notice tone="bad">{messageOf(save.error)}</Notice>}
          <div className="actions" style={{ marginTop: 0 }}>
            <button type="button" className="btn btn-plain" onClick={close}>Cancel</button>
            <button className="btn btn-primary" disabled={save.isPending}>Change password</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export default function Shell() {
  const auth = useAuth(), client = useQueryClient(), { pathname } = useLocation();
  const [changing, setChanging] = useState(false);
  const logout = useMutation({
    mutationFn: () => api("/auth/logout", "POST"),
    onSettled: () => { client.clear(); location.assign("/"); },
  });
  if (auth.isPending) return null;
  if (auth.error) return <div className="empty"><h2>LeadLens is not responding</h2><p>{messageOf(auth.error)}</p><button className="btn btn-primary" onClick={() => auth.refetch()}>Try again</button></div>;
  if (!auth.data.user) return <Navigate to="/login" replace state={{ from: pathname }} />;
  const { user } = auth.data;
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <header className="side">
        <Link className="brand" to="/app"><Logo />LeadLens</Link>
        <nav className="nav" aria-label="Main">
          <NavLink to="/app" end><LayoutDashboard />Overview</NavLink>
          <NavLink to="/app/new"><Plus />New search</NavLink>
          {user.role === "admin" && <NavLink to="/app/users"><UsersRound />Users</NavLink>}
          <NavLink to="/app/guide"><LifeBuoy />Guide</NavLink>
        </nav>
        <div className="side-foot">
          <div className="who" title={user.email}>{user.email}</div>
          <div className="row">
            <ThemeButton />
            <button className="icon-btn" onClick={() => setChanging(true)} aria-label="Change password" title="Change password"><KeyRound /></button>
            <button className="icon-btn" onClick={() => logout.mutate()} aria-label="Sign out" title="Sign out"><LogOut /></button>
          </div>
        </div>
      </header>
      <main className="main" id="main" tabIndex={-1}><Suspense fallback={<Loading />}><Outlet /></Suspense></main>
      <PasswordDialog open={changing} onClose={() => setChanging(false)} />
    </div>
  );
}
