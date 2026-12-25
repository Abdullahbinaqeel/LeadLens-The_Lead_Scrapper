"""ALG-003: turns public HTML into typed signals. It measures; it does not judge."""
import re
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup

MIN_VISIBLE_WORDS = 200
LEGACY_TAGS = ("font", "center", "marquee", "frameset", "blink")


@dataclass
class SignalValue:
    category: str
    name: str
    value: object
    evidence_ref: str


def _meta(doc, name: str) -> str | None:
    tag = doc.find("meta", attrs={"name": re.compile(rf"^{name}$", re.I)})
    return " ".join((tag.get("content") or "").split())[:500] or None if tag else None


def extract(html: str, url: str) -> list[SignalValue]:
    doc = BeautifulSoup(html, "lxml")
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    title = " ".join(doc.title.get_text().split())[:300] if doc.title else ""
    images = doc.find_all("img")
    # alt="" is valid for decorative images, so only a missing attribute counts.
    missing_alt = sum(1 for i in images if not i.has_attr("alt"))
    internal = external = 0
    for a in doc.find_all("a", href=True):
        try:
            target = urlsplit(urljoin(url, a["href"]))
        except ValueError:
            continue
        if target.scheme in ("http", "https"):
            if (target.hostname or "").removeprefix("www.") == host:
                internal += 1
            else:
                external += 1
    root = doc.find("html")
    lang = (root.get("lang") or "").strip() if root else ""
    h1, h2 = len(doc.find_all("h1")), len(doc.find_all("h2"))
    canonical = doc.find("link", rel=lambda v: v and "canonical" in v, href=True)
    legacy = [t for t in LEGACY_TAGS if doc.find(t)]
    viewport, description = _meta(doc, "viewport"), _meta(doc, "description")
    for tag in doc(["script", "style", "noscript", "template", "svg"]):
        tag.decompose()
    words = len(re.findall(r"\w+", (doc.body or doc).get_text(" ")))
    S = SignalValue
    return [
        S("SEO", "meta.title", title or None, "head > title"),
        S("SEO", "meta.description", description, "meta[name=description]"),
        S("Mobile", "meta.viewport", viewport, "meta[name=viewport]"),
        S("SEO", "html.lang", lang[:35] or None, "html[lang]"),
        S("SEO", "link.canonical", canonical["href"][:500] if canonical else None, "link[rel=canonical]"),
        S("SEO", "heading.h1_count", h1, "h1"),
        S("Content", "heading.h2_count", h2, "h2"),
        S("Accessibility", "img.total", len(images), "img"),
        S("Accessibility", "img.missing_alt", missing_alt, "img:not([alt])"),
        S("Content", "links.internal", internal, "a[href]"),
        S("Content", "links.external", external, "a[href]"),
        S("Content", "content.word_count", words, "body"),
        S("Design", "design.legacy_tags", legacy, ", ".join(LEGACY_TAGS)),
        S("SEO", "transport.https", urlsplit(url).scheme == "https", "final URL"),
    ]


def needs_render(signals: list[SignalValue]) -> bool:
    return next(s.value for s in signals if s.name == "content.word_count") < MIN_VISIBLE_WORDS
