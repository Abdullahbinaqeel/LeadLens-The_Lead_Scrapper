import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, PenLine, RefreshCw } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, messageOf, type Finding, type LeadDetail, type Rating, type Report } from "../api";
import { Dialog, FLAG_LABEL, Loading, Notice, Profiles, RATING_LABEL, Severity, StatusBadge, useTitle, when } from "../ui";

const GAUGE: Record<Rating, [number, string]> = {
  WEAK: [1, "var(--bad)"], NEEDS_ATTENTION: [2, "var(--amber)"], STRONG: [3, "var(--ok)"], NOT_MEASURED: [0, ""],
};
const show = (v: unknown) =>
  v === null || v === "" || (Array.isArray(v) && !v.length) ? "not found" : typeof v === "string" ? `“${v}”` : Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "yes" : "no") : String(v);

function FindingItem({ f, report }: { f: Finding; report: Report }) {
  const signals = f.evidence_ids.map((id) => report.signals[id]).filter(Boolean);
  return (
    <article className="finding">
      <div className="meta"><Severity level={f.severity} /><span>{f.category}</span></div>
      <h3>{f.title}</h3>
      <p className="muted">{f.explanation}</p>
      <p>{f.recommendation}</p>
      {signals.length > 0 && <dl className="evidence" style={{ margin: "4px 0 0" }}>{signals.map((s) => <div key={s.name}><dt>{s.ref}: </dt><dd>{show(s.value)}</dd></div>)}</dl>}
    </article>
  );
}

function ReportView({ report: r }: { report: Report }) {
  const measured = r.findings.filter((f) => f.source === "measured"), ai = r.findings.filter((f) => f.source === "ai");
  return (
    <div className="stack" style={{ gap: 36 }}>
      <p style={{ fontSize: 18, maxWidth: "60ch" }}>{r.summary}</p>
      {r.checks.length > 0 && <>
        <section aria-label="Ratings" className="panel ratings">{Object.entries(r.ratings).map(([name, rating]) => {
          const [n, color] = GAUGE[rating];
          return <div key={name}><h3>{name}</h3><div className="gauge" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} style={i <= n ? { background: color } : undefined} />)}</div>
            <span className={rating === "NOT_MEASURED" ? "small muted" : "small"}>{RATING_LABEL[rating]}</span></div>;
        })}</section>
        <section><h2 style={{ marginBottom: 14 }}>What was measured</h2>
          {measured.length ? measured.map((f) => <FindingItem key={f.title} f={f} report={r} />) : <p className="muted">No problems were found by the measured checks.</p>}
        </section>
        {r.status === "REVIEW_REQUIRED" && <Notice tone="warn">AI interpretation needs review, so it is not shown. The measured results above are not affected.</Notice>}
        {ai.length > 0 && <section><h2 style={{ marginBottom: 10 }}>Suggestions from AI</h2>
          <div style={{ marginBottom: 16 }}><Notice>Written by {r.model_id} from the measurements above. Check them before you use them.</Notice></div>
          {ai.map((f) => <FindingItem key={f.title} f={f} report={r} />)}</section>}
        <details><summary>All {r.checks.length} checks</summary>
          <div className="table-wrap" style={{ marginTop: 10 }}><table><thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">Observed</th></tr></thead>
            <tbody>{r.checks.map((c) => <tr key={c.id}><td>{c.label}<div className="small muted">{c.id}, {c.categories.join(" and ")}</div></td>
              <td>{c.result === "not_measured" ? <span className="muted nowrap">Not measured</span> : <Severity level={c.result} />}</td><td className="num">{c.observed}</td></tr>)}</tbody></table></div>
        </details>
      </>}
      <section><h2 style={{ marginBottom: 10 }}>Limits of this report</h2><ul className="plain">{r.limitations.map((l) => <li key={l}>{l}</li>)}</ul></section>
    </div>
  );
}

export default function LeadPage() {
  const { id } = useParams(), client = useQueryClient();
  const [version, setVersion] = useState<number | null>(null), [asking, setAsking] = useState(false);
  const lead = useQuery({
    queryKey: ["lead", id], queryFn: () => api<LeadDetail>(`/leads/${id}`),
    refetchInterval: (q) => { const l = q.state.data; return l && (l.reanalyze || ["Pending", "Analyzing"].includes(l.processing_status)) ? 2000 : false; },
  });
  const l = lead.data, latest = l?.report_versions[0], shown = version ?? latest;
  useTitle(l?.business_name ?? "Lead");
  const report = useQuery({ queryKey: ["report", id, shown], enabled: !!shown, placeholderData: keepPreviousData, queryFn: () => api<Report>(`/leads/${id}/report?version=${shown}`) });
  const seen = useRef(latest);
  useEffect(() => { if (seen.current && latest !== seen.current) setVersion(null); seen.current = latest; }, [latest]);
  const again = useMutation({
    mutationFn: () => api(`/leads/${id}/reanalyze`, "POST"),
    onSettled: () => { setAsking(false); client.invalidateQueries({ queryKey: ["lead", id] }); client.invalidateQueries({ queryKey: ["draft", id] }); },
  });
  if (lead.error) return <div className="empty"><h2>This lead could not be opened</h2><p>{messageOf(lead.error)}</p><Link className="btn btn-primary" to="/app">Back to overview</Link></div>;
  if (!l) return <Loading />;
  const waiting = ["Pending", "Analyzing"].includes(l.processing_status), busy = waiting || l.reanalyze;
  const limited = ["LIMITED_ANALYSIS", "UNREACHABLE", "INVALID_URL"].includes(l.website_status);
  const link = l.website_url && /^https?:\/\//.test(l.website_url) ? l.website_url : null;

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb"><Link to="/app">Overview</Link><span aria-hidden="true">/</span><Link to={`/app/searches/${l.request_id}`}>{l.category} in {l.location}</Link><span aria-hidden="true">/</span><span aria-current="page">{l.business_name}</span></nav>
      <div className="head">
        <div><h1>{l.business_name}</h1><p><StatusBadge lead={l} /></p></div>
        <div className="actions">
          <button className="btn btn-plain" onClick={() => setAsking(true)} disabled={busy}><RefreshCw />{busy ? "Analyzing" : "Analyze again"}</button>
          {l.draft_status && <Link className="btn btn-primary" to={`/app/leads/${l.lead_id}/outreach`}><PenLine />Open draft</Link>}
        </div>
      </div>
      {again.error && <div style={{ marginBottom: 20 }}><Notice tone="bad">{messageOf(again.error)}</Notice></div>}
      <div className="audit">
        <div className="stack">
          {limited && !waiting && <Notice tone="warn"><b>{l.website_status === "LIMITED_ANALYSIS" ? "This website was not fully checked. " : "This website could not be checked. "}</b>
            {l.reason_text ?? "The address on the listing is not a valid web address."} No quality rating was given.{latest ? " The report below is from an earlier check." : ""}</Notice>}
          {l.processing_status === "Failed" && <Notice tone="bad">Something went wrong while this lead was analyzed. Try analyzing it again.</Notice>}
          {waiting && !latest && <Notice>This lead is waiting to be analyzed.</Notice>}
          {report.error && !(report.error instanceof ApiError && report.error.status === 404) && <Notice tone="bad">{messageOf(report.error)}</Notice>}
          {report.data && <ReportView report={report.data} />}
        </div>
        <aside className="aside">
          <section><h2>Business</h2><dl className="kv">
            <div><dt>Phone</dt><dd className="num">{l.phone ? <a href={`tel:${l.phone}`}>{l.phone}</a> : "Not listed"}</dd></div>
            <div><dt>Address</dt><dd>{l.address ?? "Not listed"}</dd></div>
            <div><dt>Website</dt><dd>{link ? <a href={link} target="_blank" rel="noopener noreferrer nofollow">{link.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 60)}</a> : l.website_url ?? "None on the listing"}</dd></div>
            {l.maps_url && <div><dt>Listing</dt><dd><a href={l.maps_url} target="_blank" rel="noopener noreferrer nofollow" className="badge">Google Maps <ExternalLink size={13} aria-hidden="true" /></a></dd></div>}
          </dl></section>
          <section><h2>Services that fit</h2><Profiles items={l.profiles} /></section>
          {l.flags.length > 0 && <section><h2>Check this data</h2><ul className="plain">{l.flags.map((f) => <li key={f}>{FLAG_LABEL[f] ?? f}</li>)}</ul></section>}
          <section><h2>Record</h2><dl className="kv">
            <div><dt>Collected</dt><dd className="num">{when(l.collected_at)}</dd></div>
            <div><dt>Analyzed</dt><dd className="num">{when(l.analyzed_at)}</dd></div>
            {l.snapshot?.http_status && <div><dt>Site response</dt><dd className="num">HTTP {l.snapshot.http_status}, read as {l.snapshot.render_mode === "rendered" ? "a rendered page" : "plain HTML"}</dd></div>}
            {report.data && <div><dt>Report</dt><dd className="num">{l.report_versions.length > 1 ? (
              <select className="input" aria-label="Report version" value={shown} onChange={(e) => setVersion(Number(e.target.value))}>{l.report_versions.map((v) => <option key={v} value={v}>Version {v}{v === latest ? " (latest)" : ""}</option>)}</select>
            ) : `Version ${report.data.version}`}<div className="small muted" style={{ marginTop: 4 }}>Rules {report.data.ruleset_version}, {when(report.data.created_at)}</div></dd></div>}
          </dl></section>
        </aside>
      </div>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Analyze this lead again?">
        <p className="muted">The website is visited again and a new report version is added. Earlier reports are kept.{l.draft_status && " A new draft replaces the current one, including your edits."}</p>
        <div className="actions"><button className="btn btn-plain" onClick={() => setAsking(false)}>Cancel</button><button className="btn btn-primary" onClick={() => again.mutate()} disabled={again.isPending}>Analyze again</button></div>
      </Dialog>
    </div>
  );
}
