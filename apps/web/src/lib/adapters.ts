// Adapters from the current (interim) backend responses to the shapes the pages render.
// Each adapter passes contract-shaped data through untouched, so once the backend implements
// docs/API_CONTRACT.md these become no-ops. Missing data stays null/empty, never invented.

type Any = Record<string, any>;

export function adaptDashboard(raw: Any) {
  if (raw.kpis) return raw;
  return {
    kpis: {
      verified_events: null, tracked_events: raw.total_editions ?? null, monitored_organisers: raw.competitors ?? null,
      upcoming_events: raw.upcoming_90_days ?? null, open_alerts: raw.unread_alerts ?? null, coverage: null, countries: raw.countries ?? null,
    },
    trend: (raw.by_month ?? []).map((r: Any) => ({ period: r.month, tracked: r.editions, verified: null })),
    by_sector: [],
    by_country: (raw.by_country ?? []).map((r: Any) => ({ country: r.country, count: r.editions })),
    portfolio: [],
    upcoming: (raw.upcoming ?? []).map((e: Any) => ({
      edition_id: e.id, event_id: e.id, event: e.event_name, organiser: e.organiser?.name ?? "Unknown organiser",
      start_date: e.start_date, end_date: e.end_date, country: e.country, city: e.city,
    })),
    recent_changes: [],
    recent_alerts: [],
    legacy: true,
  };
}

/** Interim rows are editions; their detail route is keyed by edition id. */
export function adaptEventRow(raw: Any) {
  if (raw.name !== undefined && raw.organiser_id !== undefined) return raw;
  return {
    id: raw.id, edition_id: null, name: raw.event_name ?? "Untitled event", edition_label: raw.edition_label ?? null,
    start_date: raw.start_date, end_date: raw.end_date, country: raw.country, city: raw.city,
    organiser_id: raw.organiser?.id ?? "", organiser: raw.organiser?.name ?? "Unknown", sector_id: raw.sector?.id ?? null, sector: raw.sector?.name ?? null,
    status: raw.status, verification_status: raw.verification_status, last_checked_at: raw.last_checked_at,
    stale: raw.freshness === "stale", synthetic: !!raw.synthetic,
  };
}

export function adaptEventDetail(raw: Any) {
  if (Array.isArray(raw.editions)) return raw;
  return {
    id: raw.id, name: raw.event_name ?? "Untitled event", aliases: [], canonical_url: raw.source_url ?? null,
    verification_status: raw.verification_status, synthetic: !!raw.synthetic, description: raw.description ?? null,
    organiser: raw.organiser ?? { id: "", name: "" }, sector: raw.sector ?? null, last_checked_at: raw.last_checked_at,
    editions: [{
      id: raw.id, label: raw.edition_label ?? null, start_date: raw.start_date, end_date: raw.end_date, timezone: raw.timezone, status: raw.status,
      venue: raw.venue ? { ...raw.venue, city: raw.venue.city ?? raw.city, country: raw.venue.country ?? raw.country } : (raw.city || raw.country ? { id: "", name: "Unknown", city: raw.city, country: raw.country } : null),
      metrics: (raw.metrics ?? []).map((m: Any) => ({ ...m, key: m.metric_key, label: titleize(m.metric_key) })),
      participants: (raw.participants ?? []).map((p: Any, i: number) => ({ id: `${i}`, name: p.name, role: p.role })),
    }],
    evidence: raw.evidence ?? [],
    history: (raw.history ?? []).map((c: Any) => ({ ...c, summary: c.summary ?? c.field ?? "Change" })),
    legacy: true,
  };
}

export function adaptOrganiser(raw: Any) {
  return {
    ...raw, aliases: raw.aliases ?? [], website: raw.website ?? null, type: raw.type ?? null,
    tracked_events: raw.tracked_events ?? raw.editions ?? null, last_checked_at: raw.last_checked_at ?? null,
  };
}

function titleize(s: string) {
  return (s ?? "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
