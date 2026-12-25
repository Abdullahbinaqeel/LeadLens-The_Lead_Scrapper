"""HttpFetcher: public websites only.

Website addresses come from third-party listings, so they are untrusted. Each connection,
including every redirect, resolves the name, refuses non-public addresses, and connects to the
exact address that was checked. That closes the usual SSRF and DNS-rebinding routes.
"""
import ipaddress
import socket
import ssl
from dataclasses import dataclass

import httpcore
import httpx

from ..config import Settings


class BlockedAddress(Exception):
    pass


@dataclass
class FetchResponse:
    status: int
    url: str
    content_type: str
    body: str
    too_large: bool = False


def public_addresses(host: str, port: int, allow_private: bool = False) -> list[str]:
    if not allow_private and port not in (80, 443):
        raise BlockedAddress("port")
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    addresses = list(dict.fromkeys(i[4][0] for i in infos))
    if not allow_private:
        for a in addresses:
            ip = ipaddress.ip_address(a.split("%")[0])
            ip = getattr(ip, "ipv4_mapped", None) or ip
            if not ip.is_global or ip.is_multicast:
                raise BlockedAddress("address")
    return addresses


class _GuardedBackend(httpcore.SyncBackend):
    def __init__(self, allow_private: bool):
        self.allow_private = allow_private

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        try:
            addresses = public_addresses(host, port, self.allow_private)
        except (socket.gaierror, UnicodeError) as exc:
            raise httpcore.ConnectError("DNS lookup failed") from exc
        error: Exception | None = None
        for a in addresses[:3]:
            try:
                return super().connect_tcp(a, port, timeout, local_address, socket_options)
            except (httpcore.ConnectError, httpcore.ConnectTimeout) as exc:
                error = exc
        raise error or httpcore.ConnectError("No address")


class HttpFetcher:
    def __init__(self, settings: Settings):
        self.settings = settings
        transport = httpx.HTTPTransport()
        transport._pool = httpcore.ConnectionPool(
            ssl_context=ssl.create_default_context(), max_connections=20,
            network_backend=_GuardedBackend(settings.allow_private_hosts))
        self.client = httpx.Client(
            transport=transport, follow_redirects=True, max_redirects=5, trust_env=False,
            timeout=settings.request_timeout_s,
            headers={"User-Agent": settings.user_agent, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
                     "Accept-Language": "en"})

    def get(self, url: str, limit: int | None = None) -> FetchResponse:
        limit = limit or self.settings.max_response_bytes
        self.client.cookies.clear()
        with self.client.stream("GET", url) as r:
            chunks, size, too_large = [], 0, False
            for chunk in r.iter_bytes():
                size += len(chunk)
                if size > limit:
                    too_large = True
                    break
                chunks.append(chunk)
            try:
                body = b"".join(chunks).decode(r.encoding or "utf-8", "replace")
            except LookupError:
                body = b"".join(chunks).decode("utf-8", "replace")
            return FetchResponse(r.status_code, str(r.url), r.headers.get("content-type", ""), body, too_large)

    def close(self) -> None:
        self.client.close()
