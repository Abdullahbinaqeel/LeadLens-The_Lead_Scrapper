"""ReportGenerator: turns check results into findings with evidence, impact and advice."""
from ..domain.evaluation.signal_evaluator import NOT_MEASURED, CheckResult

# check: (title, why it matters, what to do, line for the outreach draft)
TEXT = {
    "CHK-01": ("The page is not set up for phones", "Without a viewport setting, phones show a shrunken desktop page that visitors must zoom and drag.", "Add a responsive viewport tag and check the layout on a phone.", "The home page is missing the setting that makes it fit a phone screen."),
    "CHK-02": ("The page title needs work", "The title is the headline people see in search results. A missing, very short or very long one is easy to skip.", "Write a title of 30 to 60 characters with the service and the city.", "The page title that appears in search results is missing, or shorter or longer than recommended."),
    "CHK-03": ("The search description needs work", "Search engines often show this text under the title. Without a good one they pick a random sentence.", "Write a description of 70 to 160 characters that says what you offer and where.", "The short description search engines can show is missing, or shorter or longer than recommended."),
    "CHK-04": ("The main heading is unclear", "One clear main heading tells visitors and search engines what the page is about.", "Use exactly one H1 heading that names the main service.", "The home page does not have one clear main heading."),
    "CHK-05": ("The page language is not declared", "Screen readers and translation tools use it to read the page correctly.", "Add a lang attribute to the html tag.", "The page does not say which language it is in, which affects screen readers."),
    "CHK-06": ("No canonical link", "If the same page opens at several addresses, search engines may split its credit between them.", "Add a canonical link to the preferred address of each page.", "The home page does not tell search engines which address is the main one."),
    "CHK-07": ("Some images have no text description", "People using screen readers get no information from these images, and neither do search engines.", "Add short alt text to meaningful images, and empty alt text to decorative ones.", "Some images have no text description for people using screen readers."),
    "CHK-08": ("The performance score is low", "Slow pages lose visitors, mostly on mobile connections.", "Compress images, remove unused scripts and enable caching.", "The home page scored below the recommended level in a mobile speed test."),
    "CHK-09": ("Main content loads slowly", "Visitors wait before they see anything useful.", "Optimise the largest image or text block at the top of the page.", "The main content takes longer than recommended to appear on mobile."),
    "CHK-10": ("The layout moves while loading", "Moving content causes wrong taps and feels unreliable.", "Reserve space for images, banners and embeds.", "Content on the home page shifts while it is loading."),
    "CHK-11": ("The home page has little text", "Visitors and search engines have little to learn about the services.", "Describe the services, location, prices or process, and common questions.", "The home page has little text explaining the services."),
    "CHK-12": ("There are no subheadings", "Most visitors scan. Subheadings help them find what they need.", "Break the page into sections with H2 headings.", "The home page has no subheadings to help visitors scan it."),
    "CHK-13": ("The layout does not adapt to screen width", "The same fixed layout is shown on every device.", "Move to a responsive layout.", "The layout does not adapt to different screen sizes."),
    "CHK-14": ("The page uses outdated layout markup", "Old presentation tags are a sign that the site has not been updated in a long time.", "Rebuild the affected parts with current HTML and CSS.", "Parts of the page are built with outdated code."),
}

# A draft must state what was measured, so "missing" and "wrong length" are worded separately.
OUTREACH = {
    ("CHK-02", "fail"): "The home page has no title for search results to show.",
    ("CHK-02", "warn"): "The page title shown in search results is {observed} long. Around 30 to 60 usually works best.",
    ("CHK-03", "fail"): "The home page has no description for search engines to show under its title.",
    ("CHK-03", "warn"): "The description for search engines is {observed} long. Around 70 to 160 usually works best.",
    ("CHK-04", "fail"): "The home page has no main heading.",
    ("CHK-04", "warn"): "The home page has several main headings, so its topic is less clear.",
}

LIMIT_REASONS = {
    "ROBOTS_DISALLOWED": "The site's robots.txt file asks automated tools not to open this page, so it was not analyzed.",
    "ACCESS_RESTRICTED": "The site refused our automated request.",
    "RATE_LIMITED_BY_SITE": "The site was busy or limited our requests.",
    "GATED_CONTENT": "The site shows a login or verification page. LeadLens does not try to get past it.",
    "NON_HTML": "The address did not return a web page.",
    "RESPONSE_TOO_LARGE": "The page was too large to analyze.",
    "PARSE_ERROR": "The page could not be read.",
    "TIMEOUT_OR_CONNECTION": "The site did not respond. This does not prove that the business has no website.",
    "TLS_ERROR": "The site's security certificate could not be verified.",
    "TOO_MANY_REDIRECTS": "The address keeps redirecting.",
    "NON_PUBLIC_ADDRESS": "The address does not point to a public website.",
}


def reason_text(reason: str | None) -> str | None:
    if not reason:
        return None
    return LIMIT_REASONS.get(reason) or f"The site answered with error {reason.removeprefix('HTTP_')}."


def measured_findings(checks: list[CheckResult], signal_ids: dict[str, str]) -> list[dict]:
    out, titles = [], set()
    failed = {c.id for c in checks if c.result in ("warn", "fail")}
    for c in sorted(checks, key=lambda c: c.result != "fail"):
        if c.result not in ("warn", "fail") or (c.id == "CHK-13" and "CHK-01" in failed):
            continue  # CHK-13 shares its signal with CHK-01: one finding is enough
        title, why, fix, line = TEXT[c.id]
        if title in titles:
            continue
        titles.add(title)
        out.append({"source": "measured", "check_id": c.id, "category": c.categories[-1] if c.id == "CHK-05" else c.categories[0],
                    "severity": c.result, "title": title, "observed": c.observed, "explanation": why,
                    "recommendation": fix,
                    "outreach": OUTREACH.get((c.id, c.result), line).format(observed=c.observed),
                    "evidence_ids": [signal_ids[n] for n in c.evidence if n in signal_ids]})
    return out


def limitations(checks: list[CheckResult], ai_status: str, rejected: int, rendered: bool | None) -> list[str]:
    out = ["Only the home page was checked, at the time shown on this report."]
    if any(c.result == NOT_MEASURED and "Performance" in c.categories for c in checks):
        out.append("Speed was not measured. Add a PageSpeed key to include it.")
    if ai_status == "DETERMINISTIC_ONLY":
        out.append("AI interpretation was not available, so this report shows measured checks only.")
    if ai_status == "REVIEW_REQUIRED":
        out.append("AI interpretation was withheld because it could not be matched to the evidence.")
    if rejected and ai_status == "VALIDATED":
        out.append(f"{rejected} AI suggestion{'s were' if rejected > 1 else ' was'} removed for lack of evidence.")
    if rendered is None:
        out.append("The page has little text without JavaScript and could not be rendered, so content results may be incomplete.")
    out.append("Accessibility results are automated checks, not a conformance review.")
    return out


def summarize(status: str, findings: list[dict], ratings: dict[str, str]) -> str:
    if status == "NO_WEBSITE":
        return "No website is linked on this business's Google Maps listing."
    weak = [k for k, v in ratings.items() if v == "WEAK"]
    if not findings:
        return "The measured checks found nothing that needs attention."
    n = len(findings)
    text = f"{n} measured {'issue' if n == 1 else 'issues'} found."
    return text + (f" Weakest: {', '.join(weak)}." if weak else " No category is rated weak.")
