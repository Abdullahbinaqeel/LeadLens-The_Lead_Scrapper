import { useDeferredValue, useEffect, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Download, RotateCcw, Search as SearchIcon, Square, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, download, messageOf, type Lead, type LeadRequest, type Page, type Profile, type WebsiteStatus } from "../api";
import LeadMap from "../LeadMap";
import { Dialog, FLAG_LABEL, GROUPS, Loading, Notice, PROFILE_LABEL, Profiles, STATUS_LABEL, StatusBadge, useTitle, when } from "../ui";
import { isRunning, StatusMix } from "./Overview";

const SIZE = 25;
const STAGE: Record<string, string> = {
  search: "Opening Google Maps", scroll: "Loading the list of businesses", details: "Reading each listing",
  blocked: "Google asked us to slow down. Waiting 4 to 7 minutes before one more try.", no_results: "Google Maps showed no list for this search",
};

function Progress({ r }: { r: LeadRequest }) {
  const at = r.status === "Queued" ? 0 : r.status === "Discovering" ? (r.stage === "details" ? 2 : 1) : 3;
  const text = r.status === "Queued" ? "Waiting for the search before it to finish"
    : r.status === "Analyzing" ? `Analyzing ${r.counts.processed} of ${r.counts.total} leads`
    : `${STAGE[r.stage ?? "search"] ?? "Working"}${r.stage === "details" && r.expected ? `: ${r.found + r.duplicates} of ${r.expected}` : ""}`;
  return (
    <div className="panel pad" style={{ marginBottom: 24 }}>
      <ol className="steps">{["Queued", "Find businesses", "Read listings", "Check websites"].map((s, i) =>
        <li key={s} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{s}</li>)}</ol>
      <div className="progress-line"><span role="status" className="num">{text}</span>{r.duplicates > 0 && <span className="muted num">{r.duplicates} {r.duplicates === 1 ? "duplicate" : "duplicates"} skipped</span>}</div>
    </div>
  );
}

export default function Search() {
  const { id } = useParams(), go = useNavigate(), client = useQueryClient();
  const [status, setStatus] = useState(""), [profile, setProfile] = useState(""), [q, setQ] = useState("");
  const [sort, setSort] = useState<{ by: "position" | "name" | "status"; desc: boolean }>({ by: "position", desc: false });
  const [page, setPage] = useState(1), [active, setActive] = useState<string | null>(null), [removing, setRemoving] = useState(false);
  const query = useDeferredValue(q.trim());

  const req = useQuery({ queryKey: ["request", id], queryFn: () => api<LeadRequest>(`/lead-requests/${id}`), refetchInterval: (s) => (s.state.data && isRunning(s.state.data) ? 2500 : false) });
  const r = req.data, running = r ? isRunning(r) : false;
  useTitle(r ? `${r.category}, ${r.location}` : "Search");
  const filters = new URLSearchParams({ ...(status && { status }), ...(profile && { profile }), ...(query && { q: query }) }).toString();
  const list = useQuery({
    queryKey: ["leads", id, filters, sort], placeholderData: keepPreviousData, refetchInterval: running ? 2500 : false,
    queryFn: () => api<Page<Lead>>(`/lead-requests/${id}/leads?size=50&sort=${sort.by}&order=${sort.desc ? "desc" : "asc"}&${filters}`),
  });
  const was = useRef(running);
  useEffect(() => { if (was.current && !running) list.refetch(); was.current = running; }, [running]);
  useEffect(() => setPage(1), [filters]);

  const act = useMutation({ mutationFn: (what: "cancel" | "retry") => api(`/lead-requests/${id}/${what}`, "POST"), onSuccess: () => req.refetch() });
  const remove = useMutation({
    mutationFn: () => api(`/lead-requests/${id}`, "DELETE"),
    onSuccess: () => { client.invalidateQueries({ queryKey: ["requests"] }); client.invalidateQueries({ queryKey: ["overview"] }); go("/app"); },
  });
  const save = useMutation({ mutationFn: (f: "csv" | "xlsx") => download(`/lead-requests/${id}/export?format=${f}&${filters}`) });

  if (req.error) return <div className="empty"><h2>This search could not be opened</h2><p>{messageOf(req.error)}</p><Link className="btn btn-primary" to="/app">Back to overview</Link></div>;
  if (!r) return <Loading />;
  const leads = list.data?.items ?? [], shown = leads.slice((page - 1) * SIZE, page * SIZE), pages = Math.ceil(leads.length / SIZE);
  const clear = () => { setStatus(""); setProfile(""); setQ(""); };
  const head = (by: "name" | "status", label: string) => (
    <th scope="col" aria-sort={sort.by === by ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button onClick={() => setSort(sort.by === by ? { by, desc: !sort.desc } : { by, desc: false })}>{label}{sort.by === by && (sort.desc ? <ArrowDown /> : <ArrowUp />)}</button>
    </th>);

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb"><Link to="/app">Overview</Link><span aria-hidden="true">/</span><span aria-current="page">{r.category}</span></nav>
      <div className="head">
        <div>
          <h1>{r.category} in {r.location}</h1>
          <p className="num">{running ? `Started ${when(r.started_at ?? r.created_at)}` : `${r.counts.total} leads, ${r.counts.with_phone} with a phone number, ${r.counts.flagged} flagged. ${r.status} ${when(r.finished_at)}`}{r.keywords && `. Keywords: ${r.keywords}`}</p>
        </div>
        <div className="actions">
          {running && <button className="btn btn-plain" onClick={() => act.mutate("cancel")} disabled={act.isPending}><Square />Stop</button>}
          {r.status === "Failed" && <button className="btn btn-primary" onClick={() => act.mutate("retry")} disabled={act.isPending}><RotateCcw />Try again</button>}
          {r.counts.total > 0 && <>
            <button className="btn btn-plain" onClick={() => save.mutate("xlsx")} disabled={save.isPending}><Download />Excel</button>
            <button className="btn btn-plain" onClick={() => save.mutate("csv")} disabled={save.isPending}><Download />CSV</button></>}
          {!running && <button className="icon-btn" onClick={() => setRemoving(true)} aria-label="Delete this search" title="Delete this search"><Trash2 /></button>}
        </div>
      </div>
      {[act.error, save.error, list.error].filter(Boolean).slice(0, 1).map((e, i) => <div key={i} style={{ marginBottom: 20 }}><Notice tone="bad">{messageOf(e)}</Notice></div>)}
      {r.error && <div style={{ marginBottom: 24 }}><Notice tone="warn">{r.error}{r.counts.total > 0 && " Trying again replaces leads that were only partly collected."}</Notice></div>}
      {running && <Progress r={r} />}

      {(r.counts.total > 0 || running) ? <>
        <div className="panel chart-grid">
          <LeadMap leads={leads} active={active} onActive={setActive} />
          <div className="chart-side"><h2>Website status</h2><StatusMix tally={r.counts.website_status} />
            <p className="small muted" style={{ marginTop: 20 }}>Positions come from each Google Maps listing. Select a mark to open the lead.</p></div>
        </div>
        <div className="filters">
          <div className="search"><SearchIcon aria-hidden="true" /><input className="input" type="search" aria-label="Search by name, address, phone or website" placeholder="Name, address or phone" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className="input" aria-label="Website status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All website statuses</option>
            {GROUPS.flatMap((g) => g.statuses).map((s: WebsiteStatus) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select className="input" aria-label="Opportunity" value={profile} onChange={(e) => setProfile(e.target.value)}>
            <option value="">All opportunities</option>
            {(Object.keys(PROFILE_LABEL) as Profile[]).map((p) => <option key={p} value={p}>{PROFILE_LABEL[p]}</option>)}
          </select>
          {filters && <button className="btn btn-quiet" onClick={clear}>Clear filters</button>}
        </div>
        <div className="panel">
          {shown.length ? (
            <div className="table-wrap"><table>
              <caption className="sr">Leads found by this search</caption>
              <thead><tr>{head("name", "Business")}<th scope="col">Phone</th>{head("status", "Website")}<th scope="col">Opportunities</th></tr></thead>
              <tbody>{shown.map((l) => (
                <tr key={l.lead_id} className={`go${active === l.lead_id ? " lit" : ""}`} onClick={() => go(`/app/leads/${l.lead_id}`)} onMouseEnter={() => setActive(l.lead_id)} onMouseLeave={() => setActive(null)}>
                  <td style={{ minWidth: 220 }}><Link className="name" to={`/app/leads/${l.lead_id}`} onClick={(e) => e.stopPropagation()}>{l.business_name}</Link>
                    <div className="muted small">{l.address ?? "No address listed"}</div>
                    {l.flags.filter((f) => f !== "NO_ADDRESS").map((f) => <div className="small" style={{ color: "var(--warn)" }} key={f}>{FLAG_LABEL[f] ?? f}</div>)}</td>
                  <td className="nowrap num">{l.phone ?? <span className="muted">Not listed</span>}</td>
                  <td><StatusBadge lead={l} />{l.website_url && <div className="muted small" style={{ maxWidth: 210, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.website_url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</div>}</td>
                  <td>{l.processing_status === "Pending" ? <span className="muted">Pending</span> : <Profiles items={l.profiles} />}</td>
                </tr>))}</tbody>
            </table></div>
          ) : <div className="empty">{filters ? <><h2>No leads match these filters</h2><p>Clear the filters or start a new search.</p><button className="btn btn-plain" onClick={clear}>Clear filters</button></> : <p style={{ margin: "0 auto" }}>Leads will be listed here as they are found.</p>}</div>}
          {pages > 1 && <div className="pager"><span className="muted num">{(page - 1) * SIZE + 1} to {Math.min(page * SIZE, leads.length)} of {leads.length}</span><span className="actions">
            <button className="btn btn-quiet" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn btn-quiet" disabled={page === pages} onClick={() => setPage(page + 1)}>Next</button></span></div>}
        </div>
      </> : !r.error && <div className="panel empty"><h2>No businesses found</h2><p>Google Maps returned nothing for this search. Try a broader category or check the city name.</p><Link className="btn btn-primary" to="/app/new">New search</Link></div>}

      <Dialog open={removing} onClose={() => setRemoving(false)} title="Delete this search?">
        <p className="muted">This removes its {r.counts.total} leads, audits and drafts. It cannot be undone.</p>
        {remove.error && <div style={{ marginTop: 14 }}><Notice tone="bad">{messageOf(remove.error)}</Notice></div>}
        <div className="actions"><button className="btn btn-plain" onClick={() => setRemoving(false)}>Keep it</button>
          <button className="btn btn-danger" onClick={() => remove.mutate()} disabled={remove.isPending}>Delete search</button></div>
      </Dialog>
    </div>
  );
}
