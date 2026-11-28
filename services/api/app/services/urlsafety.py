"""SSRF protection for outbound fetches: scheme allowlist, host allowlist, DNS resolution with
private/reserved address rejection, re-validation of every redirect hop, timeouts, byte limits."""
from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urljoin, urlsplit

import httpx

from ..config import get_settings


class UnsafeUrl(Exception):
    pass


def _ip_blocked(ip: str) -> bool:
    a = ipaddress.ip_address(ip)
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped:
        a = a.ipv4_mapped
    return (a.is_private or a.is_loopback or a.is_link_local or a.is_multicast or a.is_reserved
            or a.is_unspecified or (isinstance(a, ipaddress.IPv4Address) and a in ipaddress.ip_network("100.64.0.0/10")))


def resolve(host: str) -> list[str]:
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    except socket.gaierror as e:
        raise UnsafeUrl(f"DNS resolution failed for {host}") from e
    return sorted({i[4][0] for i in infos})


def check_url(url: str, allowed_host: str | None = None, resolver=resolve) -> str:
    p = urlsplit(url)
    schemes = {s.strip() for s in get_settings().allowed_fetch_schemes.split(",") if s.strip()}
    if p.scheme not in schemes:
        raise UnsafeUrl(f"Scheme '{p.scheme}' not allowed")
    if not p.hostname:
        raise UnsafeUrl("URL has no host")
    if p.username or p.password:
        raise UnsafeUrl("Credentials in URL are not allowed")
    host = p.hostname.lower()
    if allowed_host and host != allowed_host.lower() and not host.endswith("." + allowed_host.lower()):
        raise UnsafeUrl(f"Host {host} is not on the source allowlist ({allowed_host})")
    try:
        ips = [str(ipaddress.ip_address(host))]
    except ValueError:
        ips = resolver(host)
    if not ips:
        raise UnsafeUrl("Host did not resolve")
    for ip in ips:
        if _ip_blocked(ip):
            raise UnsafeUrl(f"Destination address {ip} is private or reserved")
    return host


def safe_fetch(url: str, allowed_host: str | None = None, *, etag: str | None = None, max_redirects: int = 3,
               resolver=resolve, transport: httpx.BaseTransport | None = None) -> dict:
    s = get_settings()
    headers = {"User-Agent": "EventraBot/2.0 (+permitted-source-monitoring)", "Accept": "*/*"}
    if etag:
        headers["If-None-Match"] = etag
    current = url
    with httpx.Client(timeout=s.fetch_timeout_seconds, follow_redirects=False, transport=transport) as client:
        for _ in range(max_redirects + 1):
            check_url(current, allowed_host, resolver)
            with client.stream("GET", current, headers=headers) as r:
                if r.status_code in (301, 302, 303, 307, 308):
                    loc = r.headers.get("location")
                    if not loc:
                        raise UnsafeUrl("Redirect without location")
                    current = urljoin(current, loc)
                    continue
                if r.status_code == 304:
                    return {"status": 304, "content": b"", "etag": etag, "url": current}
                buf = bytearray()
                for chunk in r.iter_bytes():
                    buf.extend(chunk)
                    if len(buf) > s.fetch_max_bytes:
                        raise UnsafeUrl(f"Response exceeds {s.fetch_max_bytes} bytes")
                return {"status": r.status_code, "content": bytes(buf), "etag": r.headers.get("etag"),
                        "content_type": r.headers.get("content-type", ""), "url": current}
    raise UnsafeUrl("Too many redirects")
