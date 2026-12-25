"""PageSpeedClient (INT-07). Without a key, or on any failure, nothing is measured."""
import httpx

from ..config import Settings
from ..domain.extraction.feature_extractor import SignalValue

ENDPOINT = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed"


def measure(url: str, settings: Settings) -> list[SignalValue]:
    key = settings.pagespeed_api_key.get_secret_value()
    if not key:
        return []
    try:
        r = httpx.get(ENDPOINT, params={"url": url, "strategy": "mobile", "category": "performance"},
                      headers={"X-Goog-Api-Key": key}, timeout=90)
        r.raise_for_status()
        lh = r.json()["lighthouseResult"]
        audits, score = lh["audits"], lh["categories"]["performance"]["score"]
        out = []
        if score is not None:
            out.append(SignalValue("Performance", "perf.score", round(score * 100), "PageSpeed, mobile"))
        for name, audit, scale, digits in (("perf.lcp_s", "largest-contentful-paint", 1000, 1),
                                           ("perf.cls", "cumulative-layout-shift", 1, 3)):
            value = audits.get(audit, {}).get("numericValue")
            if value is not None:
                out.append(SignalValue("Performance", name, round(value / scale, digits), f"PageSpeed, {audit}"))
        return out
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return []
