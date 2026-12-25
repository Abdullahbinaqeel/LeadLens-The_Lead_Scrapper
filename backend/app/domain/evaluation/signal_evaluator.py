"""Deterministic checks (SDS 3.4). A missing signal is NOT_MEASURED, never a failure."""
import json
from dataclasses import asdict, dataclass
from pathlib import Path

RULESET = json.loads((Path(__file__).parent / "ruleset.json").read_text("utf-8"))
RULESET_VERSION: str = RULESET["version"]
T = RULESET["thresholds"]
PASS, WARN, FAIL, NOT_MEASURED = "pass", "warn", "fail", "not_measured"


@dataclass
class CheckResult:
    id: str
    label: str
    categories: list[str]
    result: str
    evidence: list[str]  # signal names
    observed: str

    def as_dict(self) -> dict:
        return asdict(self)


def _present(d, v):
    return (PASS, "Present") if v else (d["missing"], "Not found")


def _length(lo, hi, what):
    def rule(_, v):
        n = len(v or "")
        if not n:
            return FAIL, f"No {what} found"
        return (PASS if lo <= n <= hi else WARN), f"{n} characters"
    return rule


def _one_h1(_, n):
    return (PASS if n == 1 else FAIL if n == 0 else WARN), f"{n} found"


def _alt(_, total, missing):
    if not total:
        return NOT_MEASURED, "No images on the page"
    share = (total - missing) / total
    return (PASS if missing == 0 else WARN if share >= T["alt_warn_share"] else FAIL), f"{missing} of {total} images have none"


def _score(_, v):
    return (PASS if v >= T["score_pass"] else WARN if v >= T["score_warn"] else FAIL), f"{v} out of 100"


def _lcp(_, v):
    return (PASS if v <= T["lcp_pass"] else WARN if v <= T["lcp_warn"] else FAIL), f"{v} seconds"


def _cls(_, v):
    return (PASS if v <= T["cls_pass"] else WARN if v <= T["cls_warn"] else FAIL), f"Shift score {v}"


def _words(_, n):
    return (PASS if n >= T["words_pass"] else WARN if n >= T["words_warn"] else FAIL), f"{n} words"


def _subheadings(_, n):
    return (PASS if n else WARN), f"{n} found"


def _legacy(_, tags):
    return (PASS, "None found") if not tags else (WARN if len(tags) == 1 else FAIL, ", ".join(f"<{t}>" for t in tags))


RULES = {"present": _present, "title": _length(T["title_min"], T["title_max"], "title"),
         "description": _length(T["description_min"], T["description_max"], "description"),
         "one_h1": _one_h1, "alt_coverage": _alt, "score": _score, "lcp": _lcp, "cls": _cls,
         "words": _words, "subheadings": _subheadings, "legacy": _legacy}

_unknown = [c["id"] for c in RULESET["checks"] if c["rule"] not in RULES]
if _unknown:
    raise RuntimeError(f"Ruleset uses unknown rules for {_unknown}")


def evaluate(signals: dict) -> list[CheckResult]:
    out = []
    for d in RULESET["checks"]:
        if any(name not in signals for name in d["signals"]):
            result, observed = NOT_MEASURED, "Not measured"
        else:
            result, observed = RULES[d["rule"]](d, *(signals[n] for n in d["signals"]))
        out.append(CheckResult(d["id"], d["label"], d["categories"], result, d["signals"], observed))
    return out
