import { useEffect, useRef, type ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleX, Info, Sparkles } from "lucide-react";
import type { Lead, Profile, Rating, WebsiteStatus } from "./api";

export const STATUS_LABEL: Record<WebsiteStatus, string> = {
  PENDING: "Pending", NO_WEBSITE: "No website", INVALID_URL: "Invalid URL", UNREACHABLE: "Unreachable",
  LIMITED_ANALYSIS: "Limited analysis", ANALYZED: "Analyzed",
};
export const PROFILE_LABEL: Record<Profile, string> = {
  WEB_DEVELOPMENT: "Web development", REDESIGN: "Redesign", SEO: "SEO",
  PERFORMANCE_ACCESSIBILITY: "Performance and accessibility", DIGITAL_MARKETING: "Digital marketing",
};
export const RATING_LABEL: Record<Rating, string> = {
  STRONG: "Strong", NEEDS_ATTENTION: "Needs attention", WEAK: "Weak", NOT_MEASURED: "Not measured",
};
export const FLAG_LABEL: Record<string, string> = {
  INCOMPLETE: "No phone or website listed", NO_ADDRESS: "No address listed", NAME_MISMATCH: "Listing name did not match",
  PHONE_REPEATED: "Phone shared with another lead", SOCIAL_OR_DIRECTORY_LINK: "Links to a social or directory page",
};

/** Three groups used on the chart, the overview bar and the legend. Shape and colour both carry the meaning. */
export type Group = "none" | "ok" | "unchecked" | "pending";
export const GROUPS: { key: Group; label: string; color: string; statuses: WebsiteStatus[] }[] = [
  { key: "none", label: "No website", color: "var(--mark)", statuses: ["NO_WEBSITE"] },
  { key: "ok", label: "Analyzed", color: "var(--data)", statuses: ["ANALYZED"] },
  { key: "unchecked", label: "Could not be checked", color: "var(--amber)", statuses: ["LIMITED_ANALYSIS", "UNREACHABLE", "INVALID_URL"] },
  { key: "pending", label: "Pending", color: "var(--line-strong)", statuses: ["PENDING"] },
];
export const groupOf = (s: WebsiteStatus) => GROUPS.find((g) => g.statuses.includes(s))!;

export function MarkShape({ group, r = 5 }: { group: Group; r?: number }) {
  const p = { fill: groupColor(group), stroke: "var(--surface)", strokeWidth: 2, paintOrder: "stroke" as const };
  if (group === "none") return <path d={`M0 ${-r * 1.3}L${r * 1.3} 0L0 ${r * 1.3}L${-r * 1.3} 0Z`} {...p} />;
  if (group === "unchecked") return <path d={`M0 ${-r * 1.2}L${r * 1.2} ${r}L${-r * 1.2} ${r}Z`} {...p} />;
  return <circle r={group === "pending" ? r * 0.7 : r} {...p} />;
}
const groupColor = (g: Group) => GROUPS.find((x) => x.key === g)!.color;

export const Mark = ({ group }: { group: Group }) => (
  <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><MarkShape group={group} /></svg>
);

export function StatusBadge({ lead }: { lead: Pick<Lead, "website_status" | "processing_status" | "reanalyze"> }) {
  const busy = lead.reanalyze || lead.processing_status === "Analyzing";
  return (
    <span className="badge">
      <Mark group={groupOf(lead.website_status).key} />
      {busy ? "Analyzing" : lead.processing_status === "Failed" ? "Failed" : STATUS_LABEL[lead.website_status]}
    </span>
  );
}

export const Profiles = ({ items }: { items: Profile[] }) =>
  items.length ? (
    <span className="chips">{items.map((p) => <span className="chip" key={p}>{PROFILE_LABEL[p]}</span>)}</span>
  ) : <span className="muted">None found</span>;

const SEVERITY = {
  fail: [CircleX, "Problem"], warn: [CircleAlert, "Could be better"], pass: [CircleCheck, "Good"], info: [Sparkles, "Suggestion"],
} as const;
export function Severity({ level }: { level: keyof typeof SEVERITY }) {
  const [Icon, label] = SEVERITY[level];
  return <span className={`sev ${level}`}><Icon aria-hidden="true" />{label}</span>;
}

export function Notice({ tone = "info", children, action }: { tone?: "info" | "warn" | "bad"; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === "info" ? Info : CircleAlert;
  return (
    <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon aria-hidden="true" />
      <div style={{ flex: 1 }}>{children}</div>
      {action}
    </div>
  );
}

export function Field({ id, label, error, hint, optional, children }: {
  id: string; label: string; error?: string; hint?: string; optional?: boolean; children: (p: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const note = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}{optional && <span className="optional"> (optional)</span>}</label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": note })}
      {error ? <span className="err" id={note}>{error}</span> : hint && <span className="hint" id={note}>{hint}</span>}
    </div>
  );
}

/** Native dialog: the browser traps focus and returns it to the button that opened it. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (open && !d?.open) d?.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="dialog-title">
      {open && <><h2 id="dialog-title">{title}</h2>{children}</>}
    </dialog>
  );
}

const TZ = "Asia/Karachi";
export const when = (iso: string | null | undefined) =>
  iso ? `${new Date(iso).toLocaleString("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} PKT` : "Not yet";

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} | LeadLens`; }, [title]);
}

/** Grey shapes where the content will be. They only show if loading takes a moment. */
export const Loading = ({ rows = 5, title = true }: { rows?: number; title?: boolean }) => (
  <div className="page loading" role="status">
    <span className="sr">Loading</span>
    {title && <i style={{ width: 240, height: 34, marginBottom: 28 }} />}
    <i style={{ height: title ? 220 : 44 }} />
    {Array.from({ length: rows }, (_, k) => <i key={k} style={{ height: 44 }} />)}
  </div>
);

export const Logo = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="10.5" cy="10.5" r="8" stroke="currentColor" strokeWidth="2.2" />
    <path d="M16.5 16.5L22 22" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M10.5 6.4L14.6 10.5L10.5 14.6L6.4 10.5Z" fill="var(--mark)" />
  </svg>
);
