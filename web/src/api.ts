export type WebsiteStatus = "PENDING" | "NO_WEBSITE" | "INVALID_URL" | "UNREACHABLE" | "LIMITED_ANALYSIS" | "ANALYZED";
export type Profile = "WEB_DEVELOPMENT" | "REDESIGN" | "SEO" | "PERFORMANCE_ACCESSIBILITY" | "DIGITAL_MARKETING";
export type Rating = "STRONG" | "NEEDS_ATTENTION" | "WEAK" | "NOT_MEASURED";
export type User = { user_id: string; email: string; role: "primary" | "admin"; active: boolean; created_at: string };
export type AuthState = { needs_setup: boolean; user: User | null };
type Tally<K extends string> = Partial<Record<K, number>>;

export type Overview = {
  leads: number; opportunities: number; with_phone: number; drafts_ready: number; searches: number;
  website_status: Tally<WebsiteStatus>; profiles: Tally<Profile>;
};
export type LeadRequest = {
  request_id: string; category: string; location: string; keywords: string | null; lead_count: number;
  status: "Queued" | "Discovering" | "Analyzing" | "Complete" | "Failed";
  stage: string | null; found: number; expected: number | null; duplicates: number;
  error_code: string | null; error: string | null;
  created_at: string; started_at: string | null; finished_at: string | null;
  counts: { total: number; processed: number; with_phone: number; flagged: number; website_status: Tally<WebsiteStatus>; profiles: Tally<Profile> };
};
export type Lead = {
  lead_id: string; request_id: string; position: number; business_name: string; address: string | null;
  phone: string | null; website_url: string | null; latitude: number | null; longitude: number | null;
  website_status: WebsiteStatus; status_reason: string | null; reason_text: string | null;
  processing_status: "Pending" | "Analyzing" | "Complete" | "Limited" | "Failed"; reanalyze: boolean;
  flags: string[]; profiles: Profile[]; maps_url: string | null; collected_at: string; analyzed_at: string | null;
};
export type LeadDetail = Lead & {
  category: string; location: string; report_versions: number[]; draft_status: "DRAFT" | "READY" | null;
  snapshot: { fetched_at: string; http_status: number | null; final_url: string | null; render_mode: string } | null;
};
export type Finding = {
  source: "measured" | "ai"; category: string; severity: "fail" | "warn" | "info"; title: string; observed?: string;
  explanation: string; recommendation: string; evidence_ids: string[];
};
export type Check = { id: string; label: string; categories: string[]; result: "pass" | "warn" | "fail" | "not_measured"; observed: string };
export type Report = {
  version: number; status: "VALIDATED" | "DETERMINISTIC_ONLY" | "REVIEW_REQUIRED"; summary: string;
  ratings: Record<string, Rating>; checks: Check[]; findings: Finding[]; limitations: string[]; profiles: Profile[];
  ruleset_version: string; prompt_version: string; model_id: string; created_at: string;
  signals: Record<string, { name: string; category: string; value: unknown; ref: string }>;
};
export type Draft = {
  draft_id: string; lead_id: string; body: string; service: Profile; status: "DRAFT" | "READY";
  updated_at: string; edited_at: string | null; ready_at: string | null;
};
export type Page<T> = { items: T[]; total: number; page: number; size: number };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

async function send(path: string, method: string, body?: unknown): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: { "X-Requested-With": "LeadLens", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "OFFLINE", "LeadLens is not responding. Check that it is still running, then try again.");
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new ApiError(r.status, e.code ?? "ERROR", e.message ?? "Unable to complete the request. Try again.", e.fields);
  }
  return r;
}

export async function api<T = void>(path: string, method = "GET", body?: unknown): Promise<T> {
  const r = await send(path, method, body);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

export async function download(path: string): Promise<void> {
  const r = await send(path, "GET");
  const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "leads";
  const url = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
