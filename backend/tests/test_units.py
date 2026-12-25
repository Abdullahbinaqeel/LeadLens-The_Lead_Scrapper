"""Fast tests of single modules. No network."""
import json

import pytest

from app.adapters.http_fetcher import BlockedAddress, HttpFetcher, public_addresses
from app.adapters.llm_client import LLMUnavailable
from app.config import Settings
from app.domain.analysis import ai_analysis_service as ai
from app.domain.classification.opportunity_classifier import classify
from app.domain.detection.website_detector import WebsiteDetector
from app.domain.evaluation.signal_evaluator import evaluate
from app.domain.outreach.outreach_generator import NoVerifiedFindingError, generate
from app.services import normalization as n
from app.services.export import _safe


@pytest.mark.parametrize("text,expected", [
    ("Houston, Texas", ("Houston", "Texas", "US")), ("Karachi, Pakistan", ("Karachi", "Pakistan", "")),
    ("Toronto, Ontario, Canada", ("Toronto", "Ontario", "Canada")), ("Houston", ("Houston", "", ""))])
def test_split_location(text, expected):
    assert n.split_location(text) == expected


@pytest.mark.parametrize("raw,expected", [
    ("HTTPS://WWW.Shop.com/a?utm_source=g&id=1", "https://www.shop.com/a?id=1"),
    ("https://www.google.com/url?q=https://shop.com/&sa=U", "https://shop.com/"),
    ("shop.com", "http://shop.com/"), ("", None), (None, None)])
def test_normalize_url(raw, expected):
    assert n.normalize_url(raw) == expected


@pytest.mark.parametrize("url", ["ftp://a.com", "javascript:alert(1)", "http://", "http://user:pw@a.com/", "http://a.com:99999/", "file:///c:/x"])
def test_invalid_urls(url):
    assert not n.is_valid_url(url)


def test_phone_and_dedupe():
    assert n.normalize_phone("(713) 555-0101", "US") in ("+17135550101", "(713) 555-0101")
    assert n.normalize_phone("021 34123456", "PK") == "+922134123456"
    row = lambda name, site: n.normalize_record({"name": name, "address": "1 St", "website": site, "phone": "", "maps_link": ""}, "US")
    assert row("A", "https://x.com.pk/1").dedupe_key == row("B", "http://www.x.com.pk/2").dedupe_key
    # Two businesses on Facebook are not the same business.
    assert row("A", "https://facebook.com/a").dedupe_key != row("B", "https://facebook.com/b").dedupe_key


@pytest.mark.parametrize("host", ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "::ffff:127.0.0.1", "100.64.0.1", "224.0.0.1", "localhost"])
def test_private_addresses_are_refused(host):
    with pytest.raises(BlockedAddress):
        public_addresses(host, 80)


def test_unusual_ports_are_refused():
    with pytest.raises(BlockedAddress):
        public_addresses("93.184.215.14", 6379)


def test_fetcher_refuses_loopback_when_connecting():
    import site_server
    s = Settings(allow_private_hosts=False, llm_api_key="")
    f = HttpFetcher(s)
    with pytest.raises(BlockedAddress):
        f.get("http://127.0.0.1/")
    d = WebsiteDetector(f, s)
    d.limiter.interval = 0
    assert (r := d.detect("http://127.0.0.2/")).status == "INVALID_URL" and r.reason == "NON_PUBLIC_ADDRESS"
    assert site_server.SITES


def test_redirect_to_private_address_is_refused():
    """The check runs on every connection, so a public site cannot redirect us inward."""
    import http.server
    import threading

    class Redirect(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(302)
            self.send_header("Location", "http://169.254.169.254/latest/meta-data/")
            self.end_headers()

        def log_message(self, *_):
            pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), Redirect)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    f = HttpFetcher(Settings(allow_private_hosts=False))
    backend = f.client._transport._pool._network_backend
    real = backend.connect_tcp

    def only_first_hop_open(host, port, *a, **k):
        if host == "127.0.0.1":
            backend.allow_private = True
            try:
                return real(host, port, *a, **k)
            finally:
                backend.allow_private = False
        return real(host, port, *a, **k)
    backend.connect_tcp = only_first_hop_open
    with pytest.raises(BlockedAddress):
        f.get(f"http://127.0.0.1:{srv.server_port}/")
    srv.shutdown()


BASE = {"meta.viewport": "w", "meta.title": "x" * 40, "meta.description": "x" * 100, "heading.h1_count": 1, "html.lang": "en",
        "link.canonical": "/", "img.total": 10, "img.missing_alt": 0, "perf.score": 95, "perf.lcp_s": 2.0, "perf.cls": 0.05,
        "content.word_count": 400, "heading.h2_count": 2, "design.legacy_tags": []}


@pytest.mark.parametrize("check,change,expected", [
    ("CHK-01", {"meta.viewport": None}, "fail"), ("CHK-02", {"meta.title": None}, "fail"),
    ("CHK-02", {"meta.title": "x" * 30}, "pass"), ("CHK-02", {"meta.title": "x" * 61}, "warn"),
    ("CHK-03", {"meta.description": "x" * 69}, "warn"), ("CHK-03", {"meta.description": "x" * 160}, "pass"),
    ("CHK-04", {"heading.h1_count": 0}, "fail"), ("CHK-04", {"heading.h1_count": 3}, "warn"),
    ("CHK-05", {"html.lang": None}, "fail"), ("CHK-06", {"link.canonical": None}, "warn"),
    ("CHK-07", {"img.missing_alt": 2}, "warn"), ("CHK-07", {"img.missing_alt": 3}, "fail"),
    ("CHK-07", {"img.total": 0}, "not_measured"), ("CHK-08", {"perf.score": 49}, "fail"),
    ("CHK-09", {"perf.lcp_s": 2.5}, "pass"), ("CHK-09", {"perf.lcp_s": 4.1}, "fail"), ("CHK-10", {"perf.cls": 0.2}, "warn"),
    ("CHK-11", {"content.word_count": 149}, "fail"), ("CHK-14", {"design.legacy_tags": ["font", "center"]}, "fail")])
def test_checks(check, change, expected):
    assert {c.id: c.result for c in evaluate({**BASE, **change})}[check] == expected


def test_missing_signals_are_never_failures():
    checks = evaluate({})
    assert {c.result for c in checks} == {"not_measured"}
    ratings, profiles = classify(checks)
    assert set(ratings.values()) == {"NOT_MEASURED"} and profiles == []


def test_classification():
    assert classify(evaluate(BASE)) == ({c: "STRONG" for c in ("Mobile", "SEO", "Performance", "Accessibility", "Content", "Design")}, [])
    assert classify([], no_website=True)[1] == ["WEB_DEVELOPMENT"]
    assert "REDESIGN" in classify(evaluate({**BASE, "meta.viewport": None}))[1]


class FakeLLM:
    enabled, model_id = True, "fake"

    def __init__(self, *replies):
        self.replies, self.prompts = list(replies), []

    def complete_json(self, system, user, schema):
        self.prompts.append(user)
        r = self.replies.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def reply(*evidence):
    return json.dumps({"summary": "s", "findings": [{"category": "SEO", "title": "Title", "explanation": "Why", "recommendation": "Fix",
                                                     "evidence_ids": list(e)} for e in evidence]})


SIGNALS = [("uuid-1", "meta.title", "Home"), ("uuid-2", "html.lang", None)]


@pytest.mark.parametrize("replies,status,kept,rejected", [
    ([reply(["S1"])], "VALIDATED", 1, 0), ([reply(["S1"], ["S99"], [])], "VALIDATED", 1, 2),
    ([reply(["S99"])], "REVIEW_REQUIRED", 0, 1), (["not json", reply(["S2"])], "VALIDATED", 1, 0),
    (["", ""], "REVIEW_REQUIRED", 0, 0), ([LLMUnavailable("timeout")], "DETERMINISTIC_ONLY", 0, 0)])
def test_ai_output_needs_evidence(replies, status, kept, rejected):
    r = ai.analyze(FakeLLM(*replies), "Gym", "Houston", SIGNALS, [])
    assert (r["status"], len(r["findings"]), r["rejected"]) == (status, kept, rejected)
    assert all(e.startswith("uuid-") for f in r["findings"] for e in f["evidence_ids"])


def test_groq_request_shape(monkeypatch):
    import httpx

    from app.adapters import llm_client
    sent = {}

    def post(url, **kw):
        sent.update(url=url, **kw)
        return httpx.Response(200, json={"choices": [{"message": {"content": reply(["S1"])}}]}, request=httpx.Request("POST", url))
    monkeypatch.setattr(llm_client.httpx, "post", post)
    llm = llm_client.LLMClient(Settings(llm_api_key="unit-test"))
    assert ai.analyze(llm, "Gym", "Houston", SIGNALS, [])["status"] == "VALIDATED"
    assert sent["url"] == "https://api.groq.com/openai/v1/chat/completions"
    assert sent["json"]["temperature"] == 0 and sent["json"]["response_format"]["json_schema"]["strict"] is True


def test_outreach_uses_measured_findings_only():
    f = {"source": "measured", "category": "SEO", "severity": "warn", "evidence_ids": ["a"], "outreach": "The title is short."}
    body, service = generate("Gym", ["SEO"], [f])
    assert service == "SEO" and "- The title is short." in body and len(body) <= 1200
    with pytest.raises(NoVerifiedFindingError):
        generate("Gym", ["SEO"], [{**f, "source": "ai"}])
    with pytest.raises(NoVerifiedFindingError):
        generate("Gym", [], [])
    assert "does not link to a website" in generate("Gym", ["WEB_DEVELOPMENT"], [])[0]


def test_csv_formulas_are_neutralised():
    assert _safe("=1+1") == "'=1+1" and _safe("@x") == "'@x" and _safe("-2") == "'-2"
    assert _safe("+17135550101") == "+17135550101"
