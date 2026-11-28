import csv
import io

_DANGEROUS = ("=", "+", "-", "@", "\t", "\r")


def neutralise(v):
    """Neutralise spreadsheet formula injection (FR-24)."""
    if isinstance(v, str) and v and v[0] in _DANGEROUS:
        # allow plain negative numbers
        try:
            float(v)
            return v
        except ValueError:
            return "'" + v
    return v


def to_csv(header: list[str], rows: list[list]) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(header)
    for r in rows:
        w.writerow(["" if x is None else neutralise(x if not isinstance(x, (int, float)) else x) for x in r])
    return buf.getvalue().encode("utf-8")
