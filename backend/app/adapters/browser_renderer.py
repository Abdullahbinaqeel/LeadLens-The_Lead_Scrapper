"""BrowserRenderer: headless pass for pages that are empty without JavaScript (ADR-003)."""
import threading
from urllib.parse import urlsplit

from ..config import Settings
from .http_fetcher import public_addresses

_one_at_a_time = threading.Semaphore(1)  # DR-002: one browser per worker


def render(url: str, settings: Settings) -> str | None:
    """Returns rendered HTML, or None if rendering is not possible on this machine."""
    from playwright.sync_api import sync_playwright

    checked: dict[tuple[str, int], bool] = {}

    def is_public(target: str) -> bool:
        parts = urlsplit(target)
        if parts.scheme in ("data", "blob"):
            return True
        if parts.scheme not in ("http", "https") or not parts.hostname:
            return False
        key = (parts.hostname, parts.port or (443 if parts.scheme == "https" else 80))
        if key not in checked:
            try:
                public_addresses(*key, settings.allow_private_hosts)
                checked[key] = True
            except Exception:
                checked[key] = False
        return checked[key]

    def route(r):
        if r.request.resource_type in ("image", "media", "font") or not is_public(r.request.url):
            r.abort()
        else:
            r.continue_()

    with _one_at_a_time:
        try:
            with sync_playwright() as p:
                try:
                    browser = p.chromium.launch(channel="chrome", headless=True, timeout=20_000)
                except Exception:
                    browser = p.chromium.launch(headless=True, timeout=20_000)
                try:
                    ctx = browser.new_context(user_agent=settings.user_agent, accept_downloads=False,
                                              service_workers="block")
                    ctx.route("**/*", route)
                    page = ctx.new_page()
                    page.goto(url, wait_until="domcontentloaded", timeout=30_000)
                    page.wait_for_timeout(2500)
                    html = page.content()
                    return html if len(html) <= settings.max_response_bytes * 2 else None
                finally:
                    browser.close()
        except Exception:
            return None
