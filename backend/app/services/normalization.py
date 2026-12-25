"""ALG-001: normalize provider records and compute dedupe keys."""
import hashlib
import re
from dataclasses import dataclass, field
from urllib.parse import parse_qs, parse_qsl, urlencode, urlsplit, urlunsplit

import phonenumbers

US_STATES = set("""al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny
nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc alabama alaska arizona arkansas california colorado
connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland
massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania
tennessee texas utah vermont virginia washington wisconsin wyoming""".split()) | {
    "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota",
    "rhode island", "south carolina", "south dakota", "west virginia"}
COUNTRIES = {"us": "US", "usa": "US", "united states": "US", "pakistan": "PK", "pk": "PK", "uk": "GB",
             "united kingdom": "GB", "england": "GB", "canada": "CA", "india": "IN", "uae": "AE",
             "united arab emirates": "AE", "saudi arabia": "SA", "australia": "AU", "germany": "DE",
             "france": "FR", "ireland": "IE", "singapore": "SG", "malaysia": "MY", "qatar": "QA"}
# Many unrelated businesses share these hosts, so the host cannot identify a business.
SHARED_HOSTS = ("facebook.com", "instagram.com", "linktr.ee", "google.com", "yelp.com", "twitter.com",
                "x.com", "tiktok.com", "linkedin.com", "wa.me", "youtube.com", "booksy.com", "vagaro.com")


@dataclass
class NormalizedLead:
    business_name: str
    address: str | None
    phone: str | None
    website_url: str | None
    dedupe_key: str
    maps_url: str | None
    provider_ref: str
    latitude: float | None = None
    longitude: float | None = None
    flags: list[str] = field(default_factory=list)


def collapse(text: str | None) -> str:
    # Maps labels contain private-use icon glyphs; drop them with control characters.
    cleaned = re.sub(r"[\x00-\x1f\x7f\ue000-\uf8ff]", " ", text or "")
    return re.sub(r"\s+", " ", cleaned).strip()


def split_location(location: str) -> tuple[str, str, str]:
    """'Houston, Texas' -> (city, state, country), the three fields the scraper expects."""
    parts = [p for p in (collapse(p) for p in location.split(",")) if p]
    if len(parts) >= 3:
        return ", ".join(parts[:-2]), parts[-2], parts[-1]
    if len(parts) == 2:
        return parts[0], parts[1], "US" if parts[1].lower() in US_STATES else ""
    return parts[0] if parts else "", "", ""


def region_for(location: str) -> str | None:
    _, state, country = split_location(location)
    return COUNTRIES.get(country.lower()) or COUNTRIES.get(state.lower())


def normalize_phone(raw: str, region: str | None) -> str | None:
    raw = collapse(raw)
    if not raw:
        return None
    try:
        parsed = phonenumbers.parse(raw, region)
        if phonenumbers.is_valid_number(parsed):
            return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
    except phonenumbers.NumberParseException:
        pass
    return raw[:30]


def normalize_url(raw: str | None) -> str | None:
    raw = collapse(raw)
    if not raw:
        return None
    if raw.startswith("/url?"):
        raw = "https://www.google.com" + raw
    try:
        parts = urlsplit(raw)
        host = (parts.hostname or "").lower()
        if host in ("google.com", "www.google.com") and parts.path == "/url":
            return normalize_url((parse_qs(parts.query).get("q") or [""])[0])
        if not parts.scheme and not parts.netloc and re.match(r"^[\w-]+(\.[\w-]+)+(/|$)", raw):
            return normalize_url("http://" + raw)
        port = f":{parts.port}" if parts.port else ""
    except ValueError:
        return raw[:2048]
    query = urlencode([(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                       if not k.lower().startswith("utm_")])
    return urlunsplit((parts.scheme.lower(), host + port, parts.path or "/", query, ""))[:2048]


def is_valid_url(url: str | None) -> bool:
    if not url:
        return False
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
        return (parts.scheme in ("http", "https") and "." in host and " " not in host
                and parts.username is None and (parts.port or 0) >= 0)
    except ValueError:
        return False


def base_host(url: str) -> str:
    return (urlsplit(url).hostname or "").removeprefix("www.")


def is_shared_host(host: str) -> bool:
    return any(host == s or host.endswith("." + s) for s in SHARED_HOSTS)


def normalize_record(row: dict, region: str | None) -> NormalizedLead:
    name = collapse(row.get("name"))[:200]
    address = collapse(row.get("address"))
    flags: list[str] = []
    # If the address button is missing the scraper falls back to the result card text
    # ("4.8(120)Medical spa"), which is not an address. Leave it empty instead of guessing.
    if "\u00b7" in address or re.match(r"^\d[.,]\d\s*\(|^No reviews", address):
        address = ""
    phone = normalize_phone(row.get("phone", ""), region)
    url = normalize_url(row.get("website"))
    if not name or (not phone and not url):
        flags.append("INCOMPLETE")
    if not address:
        flags.append("NO_ADDRESS")
    if row.get("mismatch"):
        flags.append("NAME_MISMATCH")
    basis = f"{name}|{address}"
    if is_valid_url(url):
        host = base_host(url)
        if is_shared_host(host):
            flags.append("SOCIAL_OR_DIRECTORY_LINK")
        else:
            basis = host
    link = row.get("maps_link") or ""
    maps_url = link if link.startswith("https://www.google.") else None
    coords = re.search(r"!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)", link)
    ref = re.search(r"!19s([\w-]+)", link) or re.search(r"!1s(0x[0-9a-f]+:0x[0-9a-f]+)", link)
    return NormalizedLead(
        business_name=name or "Unnamed listing", address=address or None, phone=phone, website_url=url,
        dedupe_key=hashlib.sha256(basis.lower().encode()).hexdigest(), maps_url=maps_url,
        provider_ref=(ref.group(1) if ref else "unknown")[:100],
        latitude=float(coords.group(1)) if coords else None,
        longitude=float(coords.group(2)) if coords else None, flags=flags)
