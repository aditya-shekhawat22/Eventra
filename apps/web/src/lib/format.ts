export const UNKNOWN = "Unknown";

/** Unknown metrics stay unknown — never rendered as 0. */
export function num(v: number | string | null | undefined, opts: Intl.NumberFormatOptions = {}): string {
  if (v === null || v === undefined || v === "") return UNKNOWN;
  const n = typeof v === "string" ? Number(v) : v;
  if (!Number.isFinite(n)) return UNKNOWN;
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1, ...opts }).format(n);
}

export function compact(v: number | null | undefined): string {
  if (v === null || v === undefined) return UNKNOWN;
  return new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

export function pct(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return UNKNOWN;
  return `${(v * 100).toFixed(digits)}%`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Date-only values are rendered without timezone shifting. */
export function dateOnly(iso: string | null | undefined): string {
  if (!iso) return UNKNOWN;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return UNKNOWN;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function dateRange(start?: string | null, end?: string | null): string {
  if (!start && !end) return "Dates unknown";
  if (!start || !end) return `${dateOnly(start)} – ${dateOnly(end)}`;
  const [ys, ms, ds] = start.split("-").map(Number);
  const [ye, me, de] = end.split("-").map(Number);
  if (ys === ye && ms === me) return ds === de ? dateOnly(start) : `${ds}–${de} ${MONTHS[ms - 1]} ${ys}`;
  if (ys === ye) return `${ds} ${MONTHS[ms - 1]} – ${de} ${MONTHS[me - 1]} ${ys}`;
  return `${dateOnly(start)} – ${dateOnly(end)}`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function relTime(iso: string | null | undefined): string {
  if (!iso) return "never";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`;
  return dateOnly(iso.slice(0, 10));
}

export function initials(name: string): string {
  return name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join("") || "?";
}

export function titleCase(s: string | null | undefined): string {
  if (!s) return "";
  return s.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function bytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}
