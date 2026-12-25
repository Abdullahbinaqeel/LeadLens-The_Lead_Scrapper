import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation } from "react-router-dom";
import { api, ApiError, messageOf, type User } from "../api";
import LensChart from "../LensChart";
import { ThemeButton, useAuth } from "../Shell";
import { Field, Logo, Notice, useTitle } from "../ui";

export default function SignIn() {
  const auth = useAuth(), client = useQueryClient(), from = (useLocation().state as { from?: string } | null)?.from;
  const [form, setForm] = useState({ email: "", password: "" });
  const setup = auth.data?.needs_setup ?? false;
  useTitle(setup ? "Set up" : "Sign in");
  const submit = useMutation({
    mutationFn: () => api<User>(setup ? "/auth/setup" : "/auth/login", "POST", form),
    onSuccess: (user) => client.setQueryData(["auth"], { needs_setup: false, user }),
  });
  if (auth.data?.user) return <Navigate to={from?.startsWith("/app") ? from : "/app"} replace />;
  const fields = submit.error instanceof ApiError ? submit.error.fields : {};
  return (
    <div className="auth">
      <div className="auth-form">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Link className="brand" to="/"><Logo />LeadLens</Link><ThemeButton />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
          <div>
            <h1>{setup ? "Create the first account" : "Sign in"}</h1>
            <p className="muted">{setup ? "This account manages LeadLens on this computer and can add other users." : "Use the account your administrator gave you."}</p>
          </div>
          {submit.error && <Notice tone="bad">{messageOf(submit.error)}</Notice>}
          <Field id="email" label="Email" error={fields.email}>{(p) => <input {...p} className="input" type="email" autoComplete="username" required autoFocus
            value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
          <Field id="password" label="Password" hint={setup ? "At least 10 characters" : undefined} error={fields.password}>{(p) => <input {...p} className="input" type="password"
            autoComplete={setup ? "new-password" : "current-password"} minLength={setup ? 10 : undefined} required value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
          <button className="btn btn-primary" disabled={submit.isPending || auth.isPending}>{setup ? "Create account" : "Sign in"}</button>
        </form>
        <p className="small muted">Your searches and leads are stored on this computer.</p>
      </div>
      <div className="auth-chart"><LensChart start={[0.7, 0.48]} /></div>
    </div>
  );
}
