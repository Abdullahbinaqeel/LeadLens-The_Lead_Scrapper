import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { api, messageOf, type LeadRequest, type Overview as Data, type Page, type Profile, type WebsiteStatus } from "../api";
import { GROUPS, Loading, Mark, Notice, PROFILE_LABEL, useTitle, when } from "../ui";

export const isRunning = (r: Pick<LeadRequest, "status">) => ["Queued", "Discovering", "Analyzing"].includes(r.status);

export function StatusMix({ tally }: { tally: Partial<Record<WebsiteStatus, number>> }) {
  const parts = GROUPS.map((g) => ({ ...g, n: g.statuses.reduce((s, k) => s + (tally[k] ?? 0), 0) })).filter((g) => g.n || g.key !== "pending");
  return (
    <>
      <div className="mix" aria-hidden="true">{parts.filter((g) => g.n).map((g) => <span key={g.key} style={{ flexGrow: g.n, background: g.color }} title={`${g.label}: ${g.n}`} />)}</div>
      <ul className="legend">{parts.map((g) => <li key={g.key}><Mark group={g.key} /><span>{g.label}</span><b className="num">{g.n}</b></li>)}</ul>
    </>
  );
}

function Requests() {
  const [page, setPage] = useState(1), go = useNavigate();
  const list = useQuery({
    queryKey: ["requests", page], queryFn: () => api<Page<LeadRequest>>(`/lead-requests?page=${page}&size=10`),
    placeholderData: keepPreviousData, refetchInterval: (q) => (q.state.data?.items.some(isRunning) ? 4000 : false),
  });
  if (list.error) return <Notice tone="bad">{messageOf(list.error)}</Notice>;
  if (!list.data) return <Loading rows={2} title={false} />;
  const pages = Math.ceil(list.data.total / 10);
  return (
    <div className="panel">
      <div className="table-wrap">
        <table>
          <caption className="sr">Your searches, newest first</caption>
          <thead><tr><th scope="col">Search</th><th scope="col">Status</th><th scope="col">Leads</th><th scope="col">No website</th><th scope="col">Started</th></tr></thead>
          <tbody>{list.data.items.map((r) => (
            <tr key={r.request_id} className="go" onClick={() => go(`/app/searches/${r.request_id}`)}>
              <td><Link className="name" to={`/app/searches/${r.request_id}`} onClick={(e) => e.stopPropagation()}>{r.category}</Link><div className="muted small">{r.location}</div></td>
              <td>{r.status}{r.status === "Analyzing" && <div className="muted small num">{r.counts.processed} of {r.counts.total}</div>}</td>
              <td className="num">{r.counts.total}</td><td className="num">{r.counts.website_status.NO_WEBSITE ?? 0}</td>
              <td className="nowrap muted num">{when(r.created_at)}</td>
            </tr>))}</tbody>
        </table>
      </div>
      {pages > 1 && <div className="pager"><span className="muted">Page {page} of {pages}</span><span className="actions">
        <button className="btn btn-quiet" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn btn-quiet" disabled={page === pages} onClick={() => setPage(page + 1)}>Next</button></span></div>}
    </div>
  );
}

export default function Overview() {
  useTitle("Overview");
  const { data: d, error } = useQuery({ queryKey: ["overview"], queryFn: () => api<Data>("/overview"), refetchInterval: 15_000 });
  if (error) return <Notice tone="bad">{messageOf(error)}</Notice>;
  if (!d) return <Loading />;
  const profiles = (Object.keys(PROFILE_LABEL) as Profile[]).map((p) => [p, d.profiles[p] ?? 0] as const).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...profiles.map(([, n]) => n));
  return (
    <div className="page">
      <div className="head"><h1>Overview</h1>{d.searches > 0 && <Link className="btn btn-primary" to="/app/new"><Plus />New search</Link>}</div>
      {!d.searches ? (
        <div className="panel empty">
          <h2>Start with one city</h2>
          <p>Choose a type of business and a place. The first leads usually appear within a minute.</p>
          <Link className="btn btn-primary" to="/app/new"><Plus />New search</Link>
        </div>
      ) : <>
        {d.leads > 0 && <><div className="panel over">
          <div>
            <div className="big num">{d.opportunities}</div>
            <p>of {d.leads} leads have something you could help with</p>
            <dl className="facts">
              <div><dt>With a phone number</dt><dd className="num">{d.with_phone}</dd></div>
              <div><dt>Drafts marked ready</dt><dd className="num">{d.drafts_ready}</dd></div>
              <div><dt>Searches</dt><dd className="num">{d.searches}</dd></div>
            </dl>
          </div>
          <div>
            <h2>Services that fit</h2>
            <ul className="bars">{profiles.map(([p, n]) => (
              <li key={p} title={`${PROFILE_LABEL[p]}: ${n} leads`}><span>{PROFILE_LABEL[p]}</span><span className="track">{n > 0 && <span className="fill" style={{ width: `${(n / top) * 100}%` }} />}</span><span className="num">{n}</span></li>))}
            </ul>
          </div>
        </div>
        <section className="section"><h2>Website status</h2><StatusMix tally={d.website_status} /></section></>}
        <section className={d.leads > 0 ? "section" : undefined}><h2 style={{ marginBottom: 14 }}>Searches</h2><Requests /></section>
      </>}
    </div>
  );
}
