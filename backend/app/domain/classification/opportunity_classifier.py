"""ALG-004: category ratings and service mapping."""
from ..evaluation.signal_evaluator import FAIL, NOT_MEASURED, RULESET, WARN, CheckResult

STRONG, NEEDS_ATTENTION, WEAK, UNRATED = "STRONG", "NEEDS_ATTENTION", "WEAK", "NOT_MEASURED"
CATEGORIES: list[str] = RULESET["categories"]
PROFILES = ("WEB_DEVELOPMENT", "REDESIGN", "SEO", "PERFORMANCE_ACCESSIBILITY", "DIGITAL_MARKETING")


def rate_category(name: str, checks: list[CheckResult]) -> str:
    rs = [c.result for c in checks if name in c.categories and c.result != NOT_MEASURED]
    if not rs:
        return UNRATED
    fail_share = rs.count(FAIL) / len(rs)
    if fail_share == 0 and rs.count(WARN) <= 1:
        return STRONG
    return NEEDS_ATTENTION if fail_share <= 0.34 else WEAK


def map_services(r: dict[str, str]) -> list[str]:
    out = []
    if WEAK in (r["Mobile"], r["Design"]):
        out.append("REDESIGN")
    if r["SEO"] in (WEAK, NEEDS_ATTENTION):
        out.append("SEO")
    if WEAK in (r["Performance"], r["Accessibility"]):
        out.append("PERFORMANCE_ACCESSIBILITY")
    if r["Content"] == WEAK:
        out.append("DIGITAL_MARKETING")
    return out


def classify(checks: list[CheckResult], *, no_website: bool = False) -> tuple[dict[str, str], list[str]]:
    ratings = {c: rate_category(c, checks) for c in CATEGORIES}
    return ratings, ["WEB_DEVELOPMENT"] if no_website else map_services(ratings)
