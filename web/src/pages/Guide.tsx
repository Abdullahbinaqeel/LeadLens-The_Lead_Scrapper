import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Mark, Notice, useTitle } from "../ui";

export default function Guide() {
  useTitle("Guide");
  const { data } = useQuery({ queryKey: ["health"], queryFn: () => api<{ ai: boolean; pagespeed: boolean }>("/health") });
  return (
    <div className="page" style={{ maxWidth: 760, margin: 0 }}>
      <div className="head"><div><h1>Guide</h1><p>What the results mean, and where they stop.</p></div></div>
      {data && (!data.ai || !data.pagespeed) && <Notice>{!data.ai && "AI suggestions are off because no Groq key is set. "}{!data.pagespeed && "Speed is not measured because no PageSpeed key is set. "}Both keys go in the file backend/.env.</Notice>}
      <section className="section"><h2>Website status</h2>
        <dl className="kv" style={{ gap: 16 }}>
          <div><dt className="badge" style={{ color: "var(--ink)", fontSize: 15, fontWeight: 600 }}><Mark group="none" />No website</dt><dd className="muted">The Google Maps listing has no website. The business may still have one that is not listed.</dd></div>
          <div><dt className="badge" style={{ color: "var(--ink)", fontSize: 15, fontWeight: 600 }}><Mark group="ok" />Analyzed</dt><dd className="muted">The home page opened and was measured.</dd></div>
          <div><dt className="badge" style={{ color: "var(--ink)", fontSize: 15, fontWeight: 600 }}><Mark group="unchecked" />Limited analysis, Unreachable or Invalid URL</dt><dd className="muted">The site blocked the check, did not respond, or has a broken address. The reason is on the lead page. No rating is given.</dd></div>
        </dl></section>
      <section className="section"><h2>Ratings</h2><p className="muted">Each category is rated from its own checks. Strong means nothing failed and at most one check could be better. Needs attention means up to a third failed. Weak means more than that. The limits are rules of thumb, not official ranking rules.</p></section>
      <section className="section"><h2>Known limits</h2><ul className="plain">
        <li>Google Maps shows about 120 results for one search. LeadLens reads up to 50.</li>
        <li>Some businesses do not list a phone number.</li>
        <li>Only the home page is checked.</li>
        <li>Google changes its pages from time to time. If names or phones come back empty, the scraper needs an update.</li>
        <li>Automated access to Google Maps is against Google's terms of service. Keep searches small and use them for study.</li>
        <li>Searches older than 12 months are deleted when LeadLens starts.</li></ul></section>
      <section className="section"><h2>If a search stops</h2><ul className="plain">
        <li>Check that nobody closed the Chrome window, then choose Try again.</li>
        <li>If Google asks for a pause, LeadLens waits 4 to 7 minutes and tries once more.</li>
        <li>If it stops again, wait a few hours before the next search.</li></ul></section>
    </div>
  );
}
