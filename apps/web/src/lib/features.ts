"use client";

// Feature readiness. A feature is "live" only when the backend actually serves it; everything
// else renders a "Coming soon" state instead of calling missing endpoints.
//
// Source of truth: GET /api/v1/features -> { data: { live: string[] } } once the backend adds it.
// Until then (404), DEFAULT_LIVE below is used. Flip a feature by adding its key there, or
// better, by returning it from the backend.
import { useQuery } from "@tanstack/react-query";
import { request } from "./api";

export const DEFAULT_LIVE = new Set<string>([
  // Shell
  "search", "notifications",
  // Basic read-only slices served by the current backend (adapted in lib/adapters.ts)
  "dashboard", "events", "events.detail", "competitors", "alerts", "settings",
]);

/** Route prefix -> feature key. Most specific first. */
export const ROUTE_FEATURES: [string, string, string][] = [
  ["/events/compare", "events.compare", "Event comparison"],
  ["/events/import", "events.import", "CSV import"],
  ["/events/", "events.detail", "Event details"],
  ["/events", "events", "Global exhibition database"],
  ["/competitors/compare", "competitors.compare", "Portfolio comparison"],
  ["/competitors/", "competitors.detail", "Competitor profiles"],
  ["/competitors", "competitors", "Competitor intelligence"],
  ["/documents/ocr", "ocr", "OCR review"],
  ["/documents", "documents", "Knowledge hub"],
  ["/dashboard", "dashboard", "Executive dashboard"],
  ["/copilot", "copilot", "AI Copilot"],
  ["/research", "research", "Deep research"],
  ["/map", "map", "Global map"],
  ["/conflicts", "conflicts", "Conflict detector"],
  ["/opportunities", "opportunities", "Opportunity finder"],
  ["/forecasts", "forecasts", "Forecasting"],
  ["/analytics", "analytics", "Business analytics"],
  ["/sources", "sources", "Data sources"],
  ["/review", "review", "Review queue"],
  ["/jobs", "jobs", "Jobs"],
  ["/alerts", "alerts", "Alerts"],
  ["/reports", "reports", "Reports"],
  ["/team", "team", "Team collaboration"],
  ["/settings", "settings", "Settings"],
];

export function featureForPath(path: string): { key: string; label: string } | null {
  for (const [prefix, key, label] of ROUTE_FEATURES) {
    if (prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(prefix + "/")) return { key, label };
  }
  return null;
}

export function useLiveFeatures(): Set<string> {
  const q = useQuery({
    queryKey: ["features"],
    queryFn: async () => {
      try {
        const r = await request<{ data: { live: string[] } }>("/api/v1/features");
        return new Set(r.data.live);
      } catch {
        return DEFAULT_LIVE;
      }
    },
    staleTime: 5 * 60_000,
  });
  return q.data ?? DEFAULT_LIVE;
}

export function useFeature(key: string): boolean {
  return useLiveFeatures().has(key);
}
