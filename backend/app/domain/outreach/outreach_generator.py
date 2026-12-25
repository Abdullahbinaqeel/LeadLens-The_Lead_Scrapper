"""OutreachGenerator (SDS 3.7): template drafts built from verified findings. Nothing is ever sent."""
TEMPLATE_VERSION = "1.0"
MAX_BODY_CHARS = 1200
MAX_FINDINGS = 2

SERVICE_LINE = {
    "WEB_DEVELOPMENT": "I build simple, mobile-friendly websites for local businesses",
    "REDESIGN": "I redesign websites so they work well on phones and look current",
    "SEO": "I help local businesses tidy up the parts of a website that search engines read",
    "PERFORMANCE_ACCESSIBILITY": "I help businesses make their websites faster and easier for everyone to use",
    "DIGITAL_MARKETING": "I help businesses write website content that answers customers' questions",
}
PROFILE_CATEGORIES = {"REDESIGN": ("Mobile", "Design"), "SEO": ("SEO",),
                      "PERFORMANCE_ACCESSIBILITY": ("Performance", "Accessibility"), "DIGITAL_MARKETING": ("Content",)}


class NoVerifiedFindingError(Exception):
    pass


def generate(business: str, profiles: list[str], findings: list[dict]) -> tuple[str, str]:
    """Returns (body, service)."""
    business = business[:120]
    if "WEB_DEVELOPMENT" in profiles:
        service = "WEB_DEVELOPMENT"
        middle = ("I came across your listing on Google Maps and noticed it does not link to a website. "
                  "If you already have one, adding it to the listing would help customers find it.")
    else:
        # Measured findings only: AI interpretation never becomes a claim in a message.
        verified = [f for f in findings if f["source"] == "measured" and f["evidence_ids"]]
        if not verified or not profiles:
            raise NoVerifiedFindingError
        service = next((p for p in profiles if any(f["category"] in PROFILE_CATEGORIES[p] for f in verified)), None)
        if service is None:
            raise NoVerifiedFindingError
        related = [f for f in verified if f["category"] in PROFILE_CATEGORIES[service]]
        related.sort(key=lambda f: f["severity"] != "fail")
        picked = related[:MAX_FINDINGS]
        intro = "one thing" if len(picked) == 1 else "two things"
        middle = (f"I was looking at your website and noticed {intro} that could be improved:\n\n"
                  + "\n".join(f"- {f['outreach']}" for f in picked))
    body = (f"Hi {business} team,\n\n{middle}\n\n{SERVICE_LINE[service]}. "
            "Would you be open to a short call this week? I can share what I found and you can decide if it is useful."
            "\n\nBest regards,\n[Your name]")
    return body[:MAX_BODY_CHARS], service
