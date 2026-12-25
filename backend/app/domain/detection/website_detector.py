"""ALG-002: exactly one website status per lead. Failures become statuses, never exceptions."""
import re
import threading
import time
from dataclasses import dataclass
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

from ...services.normalization import is_valid_url

ROBOTS_TTL_S = 3600


@dataclass
class DetectionResult:
    status: str
    reason: str | None = None
    http_status: int | None = None
    final_url: str | None = None
    html: str | None = None


class HostRateLimiter:
    """At most one request per host per interval, across all analysis threads."""

    def __init__(self, interval: float):
        self.interval = interval
        self.lock = threading.Lock()
        self.next_slot: dict[str, float] = {}

    def wait_for(self, host: str) -> None:
        with self.lock:
            now = time.monotonic()
            slot = max(now, self.next_slot.get(host, 0))
            self.next_slot[host] = slot + self.interval
        time.sleep(max(0, slot - now))


def looks_gated(html: str) -> bool:
    head = html[:200_000].lower()
    title = re.search(r"<title[^>]*>(.*?)</title>", head, re.S)
    t = title.group(1).strip() if title else ""
    if re.search(r"just a moment|attention required|access denied|captcha|verify you are human|are you a robot", t):
        return True
    has_password = re.search(r"<input[^>]+type=[\"']?password", head) is not None
    return has_password and re.match(r"(log ?in|sign ?in)\b", t) is not None


class WebsiteDetector:
    def __init__(self, fetcher, settings, sleep=time.sleep):
        self.fetcher, self.settings, self.sleep = fetcher, settings, sleep
        self.limiter = HostRateLimiter(settings.host_min_interval_s)
        self.robots: dict[str, tuple[float, RobotFileParser | None]] = {}

    def allowed(self, url: str) -> bool:
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        cached = self.robots.get(origin)
        if not cached or time.monotonic() - cached[0] > ROBOTS_TTL_S:
            policy = None  # no readable policy means allowed
            try:
                self.limiter.wait_for(parts.netloc)
                r = self.fetcher.get(origin + "/robots.txt", limit=500_000)
                if r.status == 200 and "html" not in r.content_type:
                    policy = RobotFileParser()
                    policy.parse(r.body.splitlines())
            except Exception:  # the page request that follows reports the real problem
                pass
            cached = self.robots[origin] = (time.monotonic(), policy)
        return cached[1] is None or cached[1].can_fetch(self.settings.user_agent.split("/")[0], url)

    def detect(self, url: str | None) -> DetectionResult:
        if not url:
            return DetectionResult("NO_WEBSITE")
        if not is_valid_url(url) and not self.settings.allow_private_hosts:
            return DetectionResult("INVALID_URL")
        if not self.allowed(url):
            return DetectionResult("LIMITED_ANALYSIS", "ROBOTS_DISALLOWED")
        resp, reason = None, "TIMEOUT_OR_CONNECTION"
        for attempt in range(self.settings.max_retries + 1):
            self.limiter.wait_for(urlsplit(url).netloc)
            try:
                resp = self.fetcher.get(url)
            except Exception as exc:
                resp = None
                name = type(exc).__name__
                if name == "BlockedAddress":
                    return DetectionResult("INVALID_URL", "NON_PUBLIC_ADDRESS")
                if name == "TooManyRedirects":
                    return DetectionResult("UNREACHABLE", "TOO_MANY_REDIRECTS")
                if "CERTIFICATE" in str(exc).upper():
                    return DetectionResult("UNREACHABLE", "TLS_ERROR")
                continue
            if resp.status in (429, 503) and attempt < self.settings.max_retries:
                self.sleep(2 ** attempt)
                continue
            break
        if resp is None:
            return DetectionResult("UNREACHABLE", reason)
        meta = {"http_status": resp.status, "final_url": resp.url[:2048]}
        if resp.status in (401, 403):
            return DetectionResult("LIMITED_ANALYSIS", "ACCESS_RESTRICTED", **meta)
        if resp.status in (429, 503):
            return DetectionResult("LIMITED_ANALYSIS", "RATE_LIMITED_BY_SITE", **meta)
        if resp.status >= 400:
            return DetectionResult("UNREACHABLE", f"HTTP_{resp.status}", **meta)
        if resp.too_large:
            return DetectionResult("LIMITED_ANALYSIS", "RESPONSE_TOO_LARGE", **meta)
        if "html" not in resp.content_type.lower():
            return DetectionResult("LIMITED_ANALYSIS", "NON_HTML", **meta)
        if looks_gated(resp.body):
            return DetectionResult("LIMITED_ANALYSIS", "GATED_CONTENT", **meta)
        return DetectionResult("ANALYZED", None, html=resp.body, **meta)
