import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleCheck, Copy } from "lucide-react";
import { Link, useBlocker, useParams } from "react-router-dom";
import { api, ApiError, messageOf, type Draft, type LeadDetail } from "../api";
import { Dialog, Loading, Notice, PROFILE_LABEL, useTitle, when } from "../ui";

const MAX = 1200;

export default function Outreach() {
  const { id } = useParams(), client = useQueryClient();
  const lead = useQuery({ queryKey: ["lead", id], queryFn: () => api<LeadDetail>(`/leads/${id}`) });
  const draft = useQuery({ queryKey: ["draft", id], queryFn: () => api<Draft>(`/leads/${id}/outreach`), refetchOnWindowFocus: false });
  const d = draft.data, l = lead.data;
  const [text, setText] = useState(""), [copied, setCopied] = useState(false);
  useTitle(l ? `Draft for ${l.business_name}` : "Draft");
  useEffect(() => { if (d) setText(d.body); }, [d?.draft_id, d?.updated_at]);
  const dirty = !!d && text !== d.body;
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  const put = (x: Draft) => { client.setQueryData(["draft", id], x); client.invalidateQueries({ queryKey: ["lead", id] }); client.invalidateQueries({ queryKey: ["overview"] }); };
  const write = () => api<Draft>(`/outreach-drafts/${d!.draft_id}`, "PATCH", { text, updated_at: d!.updated_at });
  const save = useMutation({ mutationFn: write, onSuccess: put });
  const ready = useMutation({
    mutationFn: async () => { if (dirty) put(await write()); return api<Draft>(`/outreach-drafts/${d!.draft_id}/ready`, "POST"); },
    onSuccess: put,
  });
  const error = save.error ?? ready.error, conflict = error instanceof ApiError && error.status === 409;
  const copy = async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); };

  if (lead.error) return <div className="empty"><h2>This lead could not be opened</h2><p>{messageOf(lead.error)}</p><Link className="btn btn-primary" to="/app">Back to overview</Link></div>;
  if (!l || draft.isPending) return <Loading />;
  const crumbs = <nav className="crumbs" aria-label="Breadcrumb"><Link to="/app">Overview</Link><span aria-hidden="true">/</span><Link to={`/app/searches/${l.request_id}`}>{l.category} in {l.location}</Link><span aria-hidden="true">/</span><Link to={`/app/leads/${l.lead_id}`}>{l.business_name}</Link><span aria-hidden="true">/</span><span aria-current="page">Draft</span></nav>;
  if (!d) return <div className="page">{crumbs}<div className="panel empty"><h2>No draft for this lead</h2><p>{messageOf(draft.error)}</p><Link className="btn btn-primary" to={`/app/leads/${id}`}>Back to the audit</Link></div></div>;
  return (
    <div className="page">
      {crumbs}
      <div className="head">
        <div><h1>Draft for {l.business_name}</h1><p>Offers {PROFILE_LABEL[d.service] === "SEO" ? "SEO" : PROFILE_LABEL[d.service].toLowerCase()}. LeadLens never sends it, so copy it when you are happy with it.</p></div>
        <div className="actions">
          <button className="btn btn-plain" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy text"}</button>
          <button className="btn btn-primary" onClick={() => ready.mutate()} disabled={ready.isPending || !text.trim() || (d.status === "READY" && !dirty)}><CircleCheck />{d.status === "READY" && !dirty ? "Ready" : "Mark ready"}</button>
        </div>
      </div>
      <div className="audit">
        <div className="stack">
          {error && <Notice tone="bad" action={conflict && <button className="link nowrap" onClick={() => { save.reset(); ready.reset(); draft.refetch(); }}>Load latest</button>}>{messageOf(error)}</Notice>}
          <div className="panel letter-panel">
            <textarea className="letter" aria-label="Draft text" aria-describedby="count" maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="letter-foot">
              <span id="count" className="small num" style={{ color: text.length >= MAX ? "var(--bad)" : "var(--ink-2)" }}>{text.length} of {MAX} characters</span>
              <span className="actions" style={{ alignItems: "center" }}><span className="small muted" role="status">{dirty ? "Unsaved changes" : d.edited_at ? `Saved ${when(d.edited_at)}` : "Not edited yet"}</span>
                <button className="btn btn-plain" onClick={() => save.mutate()} disabled={!dirty || save.isPending || !text.trim()}>Save</button></span>
            </div>
          </div>
        </div>
        <aside className="aside">
          <section><h2>Before you use it</h2><ul className="plain">
            <li>Replace [Your name] with your own.</li><li>Open the website and confirm the points still apply.</li><li>Follow the rules for contacting businesses where they are based.</li></ul></section>
          <section><h2>Status</h2><p className="muted">{d.status === "READY" && !dirty ? `Marked ready ${when(d.ready_at)}` : "Draft. Editing a ready draft turns it back into a draft."}</p></section>
        </aside>
      </div>
      <Dialog open={blocker.state === "blocked"} onClose={() => blocker.reset?.()} title="Leave without saving?">
        <p className="muted">Your changes to this draft have not been saved.</p>
        <div className="actions"><button className="btn btn-plain" onClick={() => blocker.reset?.()}>Keep editing</button><button className="btn btn-danger" onClick={() => blocker.proceed?.()}>Discard changes</button></div>
      </Dialog>
    </div>
  );
}
