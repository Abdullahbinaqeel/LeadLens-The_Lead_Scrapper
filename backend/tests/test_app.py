"""End-to-end tests: API, worker, stand-in scraper and local test websites."""
import csv
import io

import pytest
from conftest import search, wait_for
from openpyxl import load_workbook

V = "/api/v1"


# ---- pipeline ----------------------------------------------------------------
def test_search_completes(done):
    assert done["status"] == "Complete"
    assert done["counts"]["total"] == 14 and done["duplicates"] == 1  # the second Bayou shares a website
    assert done["counts"]["processed"] == 14


@pytest.mark.parametrize("name,status,reason", [
    ("Heights Barbell Room", "NO_WEBSITE", None), ("Bayou Strength Club", "ANALYZED", None), ("Montrose Movement Studio", "ANALYZED", None),
    ("Rice Village Yoga", "LIMITED_ANALYSIS", "ACCESS_RESTRICTED"), ("Memorial Pilates", "UNREACHABLE", "HTTP_404"),
    ("Midtown CrossTrain", "LIMITED_ANALYSIS", "ROBOTS_DISALLOWED"), ("Spring Branch Gym", "LIMITED_ANALYSIS", "NON_HTML"),
    ("Medical Center Wellness", "LIMITED_ANALYSIS", "GATED_CONTENT")])
def test_website_status(leads, name, status, reason):
    assert (leads[name]["website_status"], leads[name]["status_reason"]) == (status, reason)


def test_failed_access_is_never_no_website(leads):
    assert all(not x["website_url"] for x in leads.values() if x["website_status"] == "NO_WEBSITE")
    assert all(not x["profiles"] for x in leads.values() if x["website_status"] in ("UNREACHABLE", "LIMITED_ANALYSIS"))


def test_data_flags(leads):
    assert "PHONE_REPEATED" in leads["Memorial Pilates"]["flags"] and "PHONE_REPEATED" in leads["Midtown CrossTrain"]["flags"]
    assert "NAME_MISMATCH" in leads["Medical Center Wellness"]["flags"]
    assert leads["Eastside Iron"]["address"] is None  # card text is not an address
    assert leads["Third Ward Boxing"]["flags"] == ["INCOMPLETE"]
    assert leads["Bayou Strength Club"]["latitude"] == 29.7561


def test_report_evidence(client, leads):
    r = client.get(f"{V}/leads/{leads['Bayou Strength Club']['lead_id']}/report").json()
    assert r["status"] == "DETERMINISTIC_ONLY" and r["ratings"]["Mobile"] == "WEAK" and r["ratings"]["Performance"] == "NOT_MEASURED"
    assert r["findings"] and all(f["evidence_ids"] and all(e in r["signals"] for e in f["evidence_ids"]) for f in r["findings"])
    assert any("Speed was not measured" in x for x in r["limitations"])
    good = client.get(f"{V}/leads/{leads['Montrose Movement Studio']['lead_id']}/report").json()
    assert good["findings"] == [] and good["profiles"] == []


def test_no_report_when_not_analyzed(client, leads):
    assert client.get(f"{V}/leads/{leads['Memorial Pilates']['lead_id']}/report").status_code == 404
    assert client.get(f"{V}/leads/{leads['Montrose Movement Studio']['lead_id']}/outreach").status_code == 404


def test_reanalyze_adds_version(client, leads):
    import time
    lid = leads["Galleria Fitness Lab"]["lead_id"]
    assert client.post(f"{V}/leads/{lid}/reanalyze").status_code == 202
    for _ in range(150):
        x = client.get(f"{V}/leads/{lid}").json()
        if len(x["report_versions"]) == 2:
            break
        time.sleep(0.1)
    assert x["report_versions"] == [2, 1] and client.get(f"{V}/leads/{lid}/report?version=1").json()["version"] == 1


def test_outreach_flow(client, leads):
    d = client.get(f"{V}/leads/{leads['Bayou Strength Club']['lead_id']}/outreach").json()
    url = f"{V}/outreach-drafts/{d['draft_id']}"
    assert client.post(url + "/ready").json()["status"] == "READY"
    d = client.get(f"{V}/leads/{d['lead_id']}/outreach").json()
    e = client.patch(url, json={"text": "Edited", "updated_at": d["updated_at"]}).json()
    assert e["status"] == "DRAFT" and e["body"] == "Edited" and e["ready_at"] is None
    assert client.patch(url, json={"text": "Stale", "updated_at": d["updated_at"]}).status_code == 409
    assert client.patch(url, json={"text": "x" * 1201, "updated_at": e["updated_at"]}).status_code == 422
    assert client.post(url + "/send").status_code in (404, 405)  # sending must not exist


def test_filters(client, done):
    base = f"{V}/lead-requests/{done['request_id']}/leads"
    assert {x["website_status"] for x in client.get(base + "?status=NO_WEBSITE").json()["items"]} == {"NO_WEBSITE"}
    assert client.get(base + "?q=heights").json()["total"] == 1
    assert client.get(base + "?q=%25").json()["total"] == 0  # wildcards are searched literally
    assert client.get(base + "?profile=SEO").json()["total"] >= 1
    names = [x["business_name"].lower() for x in client.get(base + "?sort=name&order=desc&size=50").json()["items"]]
    assert names == sorted(names, reverse=True)


def test_exports(client, done):
    base = f"{V}/lead-requests/{done['request_id']}/export"
    r = client.get(base + "?format=csv")
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert len(rows) == 15 and rows[2][3] == "Not available" and "gyms-houston-texas.csv" in r.headers["content-disposition"]
    assert any(x[0].startswith("'=HYPERLINK") for x in rows)
    ws = load_workbook(io.BytesIO(client.get(base + "?format=xlsx").content)).active
    assert ws.max_row == 15 and all(c.data_type != "f" for row in ws for c in row)
    assert client.get(base + "?q=nomatch").status_code == 400
    assert client.get(base + "?format=pdf").status_code == 422


def test_failed_and_empty_searches(client):
    r = wait_for(client, search(client, "crash"), "Failed")
    assert r["error_code"] == "SCRAPER_FAILED" and "Error" not in r["error"]
    assert client.post(f"{V}/lead-requests/{r['request_id']}/retry").status_code == 202
    wait_for(client, r["request_id"], "Failed")
    e = wait_for(client, search(client, "nothing here"), "Complete")
    assert e["counts"]["total"] == 0


def test_stop_and_delete(client):
    rid = search(client, "hang")
    wait_for(client, rid, "Discovering")
    assert client.delete(f"{V}/lead-requests/{rid}").status_code == 409
    client.post(f"{V}/lead-requests/{rid}/cancel")
    assert wait_for(client, rid, "Failed", timeout=15)["error_code"] == "CANCELLED"
    assert client.delete(f"{V}/lead-requests/{rid}").status_code == 204
    assert client.get(f"{V}/lead-requests/{rid}").status_code == 404


# ---- security ----------------------------------------------------------------
@pytest.mark.parametrize("body,field", [
    ({"category": "", "location": "Houston, Texas"}, "category"), ({"category": "gyms", "location": ""}, "location"),
    ({"category": "gyms", "location": "Houston"}, "location"), ({"category": "gyms", "location": "A, B", "lead_count": 51}, "lead_count"),
    ({"category": "../../evil", "location": "A, B"}, "category"), ({"category": "gyms", "location": "..\\..\\x, B"}, "location"),
    ({"category": "gyms", "location": "A, B", "keywords": "$(calc)"}, "keywords")])
def test_search_validation(client, body, field):
    r = client.post(f"{V}/lead-requests", json=body)
    assert r.status_code == 422 and field in r.json()["fields"]


def test_everything_needs_a_session(anon, done, leads):
    lid = next(iter(leads.values()))["lead_id"]
    for path in ("overview", "lead-requests", f"lead-requests/{done['request_id']}", f"lead-requests/{done['request_id']}/leads",
                 f"lead-requests/{done['request_id']}/export", f"leads/{lid}", f"leads/{lid}/report", f"leads/{lid}/outreach", "admin/users"):
        assert anon.get(f"{V}/{path}").status_code == 401, path
    assert anon.post(f"{V}/auth/setup", json={"email": "x@x.test", "password": "another-long-one"}).status_code == 409


def test_users_are_separated(client, anon, done, leads):
    u = client.post(f"{V}/admin/users", json={"email": "Member@leadlens.test"}).json()
    login = {"email": "member@leadlens.test", "password": u["temporary_password"]}
    r = anon.post(f"{V}/auth/login", json=login)
    assert r.status_code == 200 and "httponly" in r.headers["set-cookie"].lower() and "samesite=lax" in r.headers["set-cookie"].lower()
    lid = leads["Bayou Strength Club"]["lead_id"]
    draft = client.get(f"{V}/leads/{lid}/outreach").json()
    assert anon.get(f"{V}/lead-requests/{done['request_id']}").status_code == 403
    assert anon.get(f"{V}/leads/{lid}").status_code == 403
    assert anon.post(f"{V}/outreach-drafts/{draft['draft_id']}/ready").status_code == 403
    assert anon.get(f"{V}/admin/users").status_code == 403
    assert anon.get(f"{V}/lead-requests").json()["total"] == 0
    assert client.patch(f"{V}/admin/users/{u['user_id']}", json={"active": False}).status_code == 200
    assert anon.get(f"{V}/overview").status_code == 401  # disabled at once
    me = client.get(f"{V}/auth/state").json()["user"]["user_id"]
    assert client.patch(f"{V}/admin/users/{me}", json={"role": "primary"}).status_code == 409


def test_lockout(client, anon):
    u = client.post(f"{V}/admin/users", json={"email": "lock@leadlens.test"}).json()
    codes = [anon.post(f"{V}/auth/login", json={"email": "lock@leadlens.test", "password": "wrong"}).status_code for _ in range(6)]
    assert codes == [401] * 5 + [423]
    assert anon.post(f"{V}/auth/login", json={"email": "lock@leadlens.test", "password": u["temporary_password"]}).status_code == 423


def test_cross_site_requests_are_refused(client):
    assert client.post(f"{V}/lead-requests", json={}, headers={"X-Requested-With": ""}).status_code == 403
    assert client.post(f"{V}/lead-requests", json={}, headers={"Origin": "https://evil.test"}).status_code == 403
    assert client.get(f"{V}/health", headers={"Host": "evil.test"}).status_code == 400


def test_headers_and_errors(client):
    r = client.get(f"{V}/health")
    assert r.json()["status"] == "ok" and "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["cache-control"] == "no-store"
    assert client.get(f"{V}/nope").status_code == 404
    assert client.get("/..%2f..%2fbackend%2f.env").headers["content-type"].startswith(("text/html", "application/json"))
