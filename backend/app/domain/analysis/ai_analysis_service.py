"""AIAnalysisService and ALG-005: only findings backed by real signals survive."""
import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

PROMPT_VERSION = "1.0"
SYSTEM_PROMPT = (Path(__file__).parent / "prompt_v1.txt").read_text("utf-8")
MAX_SCHEMA_RETRIES = 1


class Finding(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: Literal["Mobile", "SEO", "Performance", "Accessibility", "Content", "Design"]
    title: str = Field(min_length=3, max_length=160)
    explanation: str = Field(min_length=3, max_length=700)
    recommendation: str = Field(min_length=3, max_length=700)
    evidence_ids: list[str]


class FindingsOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    summary: str = Field(max_length=700)
    findings: list[Finding] = Field(max_length=12)


def _obj(props: dict) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


_S = {"type": "string"}
WIRE_SCHEMA = _obj({"summary": _S, "findings": {"type": "array", "items": _obj({
    "category": {"type": "string", "enum": ["Mobile", "SEO", "Performance", "Accessibility", "Content", "Design"]},
    "title": _S, "explanation": _S, "recommendation": _S, "evidence_ids": {"type": "array", "items": _S}})}})


def validate(raw: str, valid_ids: set[str]) -> tuple[FindingsOutput | None, list[Finding], int]:
    """Returns (parsed or None, supported findings, number rejected)."""
    try:
        parsed = FindingsOutput.model_validate_json(raw)
    except ValidationError:
        return None, [], 0
    ok = [f for f in parsed.findings if f.evidence_ids and all(e in valid_ids for e in f.evidence_ids)]
    return parsed, ok, len(parsed.findings) - len(ok)


def analyze(llm, business: str, location: str, signals: list[tuple[str, str, object]], checks: list[dict]) -> dict:
    """signals: (signal_id, name, value). Returns {status, summary, findings, rejected}."""
    empty = {"summary": None, "findings": [], "rejected": 0}
    if not llm.enabled:
        return {"status": "DETERMINISTIC_ONLY", **empty}
    short = {f"S{i}": s for i, s in enumerate(signals[:60], 1)}
    by_name = {s[1]: k for k, s in short.items()}
    evidence = {
        "business": business, "location": location,
        "signals": [{"id": k, "name": s[1], "value": s[2]} for k, s in short.items()],
        "checks": [{"check": c["label"], "result": c["result"], "observed": c["observed"],
                    "signals": [by_name[n] for n in c["evidence"] if n in by_name]} for c in checks[:40]]}
    user = json.dumps(evidence, ensure_ascii=False)
    for _ in range(MAX_SCHEMA_RETRIES + 1):
        try:
            raw = llm.complete_json(SYSTEM_PROMPT, user, WIRE_SCHEMA)
        except Exception:
            return {"status": "DETERMINISTIC_ONLY", **empty}
        parsed, ok, rejected = validate(raw, set(short))
        if parsed is None:
            continue
        if parsed.findings and not ok:
            return {"status": "REVIEW_REQUIRED", **empty, "rejected": rejected}
        findings = [{**f.model_dump(), "evidence_ids": [short[e][0] for e in f.evidence_ids]} for f in ok[:5]]
        # A summary can lean on a rejected finding, so it is only kept when everything was supported.
        return {"status": "VALIDATED", "summary": None if rejected else parsed.summary,
                "findings": findings, "rejected": rejected}
    return {"status": "REVIEW_REQUIRED", **empty}
