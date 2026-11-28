"use client";

import { Download, Globe2, Map as MapIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection, Point } from "geojson";
import { feature } from "topojson-client";
import countries110 from "world-atlas/countries-110m.json";
import { CountrySelect, DateCell, OrganiserSelect, SectorSelect } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, CardHeader, Checkbox, Drawer, EmptyState, FilterBar, KeyValue, Notice, PageHeader, Spinner, StatusBadge, cx } from "@/components/ui";
import { countryName } from "@/lib/countries";
import { saveText } from "@/lib/csv";
import { num } from "@/lib/format";
import { useUrlFilters, useWsQuery } from "@/lib/hooks";

type EventProps = { id: string; event_id: string; name: string; organiser: string; organiser_id: string; sector?: string | null; start_date?: string | null; end_date?: string | null; country?: string | null; city?: string | null; geo_source: string; competitor: boolean };
type Aggregates = {
  years: { min: number; max: number };
  countries: { country: string; lat: number; lng: number; events: number; opportunity_score?: number | null; forecast?: number | null; forecast_label?: string | null }[];
  conflicts: { id: string; a: [number, number]; b: [number, number]; severity: string; label: string }[];
  ungeocoded: number;
};
type CountryDetail = { country: string; events: number; organisers: number; sectors: { sector: string; count: number }[]; cities: { city: string; count: number }[]; opportunity_score?: number | null; upcoming: { event_id: string; name: string; start_date: string; end_date: string; city?: string | null }[] };

const LAYERS = [
  ["events", "Event clusters"], ["density", "Density heatmap"], ["competitors", "Competitor layer"],
  ["opportunity", "Opportunity heat"], ["conflicts", "Conflict / risk"], ["forecast", "Forecast overlay"],
] as const;
type LayerId = (typeof LAYERS)[number][0];

const BASE_STYLE: any = {
  version: 8,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#EAF1F6" } }],
};

export default function MapPage() {
  const toast = useToast();
  const [f, setF, reset] = useUrlFilters({ sector: "", organiser: "", country: "", year: "", projection: "mercator", layers: "events,density" });
  const layers = new Set(f.layers.split(",").filter(Boolean) as LayerId[]);
  const agg = useWsQuery<Aggregates>("/map/aggregates", { year: f.year, sector: f.sector, organiser: f.organiser });
  const feats = useWsQuery<FeatureCollection<Point, EventProps>>("/map/features", { year: f.year, sector: f.sector, organiser: f.organiser, country: f.country, layers: f.layers });
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [mapErr, setMapErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<EventProps | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const years = agg.data?.data.years;
  const year = f.year ? Number(f.year) : years?.max;

  const world = useMemo(() => feature(countries110 as any, (countries110 as any).objects.countries) as unknown as FeatureCollection, []);

  // init
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const ml = (await import("maplibre-gl")).default;
        if (cancelled || !box.current) return;
        const m = new ml.Map({
          container: box.current, style: BASE_STYLE, center: [10, 30], zoom: 1.3, attributionControl: false,
          canvasContextAttributes: { preserveDrawingBuffer: true }, renderWorldCopies: false,
        } as any);
        m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        m.addControl(new ml.AttributionControl({ compact: true, customAttribution: "Boundaries: Natural Earth via world-atlas (public domain)" }));
        m.on("load", () => {
          m.addSource("world", { type: "geojson", data: world });
          m.addLayer({ id: "land", type: "fill", source: "world", paint: { "fill-color": "#FFFFFF" } });
          m.addLayer({ id: "borders", type: "line", source: "world", paint: { "line-color": "#C9D6E2", "line-width": 0.6 } });
          m.addSource("agg", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          m.addSource("conf", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          m.addSource("ev", { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 40, clusterMaxZoom: 9 });
          m.addSource("evraw", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          m.addLayer({ id: "density", type: "heatmap", source: "evraw", paint: { "heatmap-radius": 22, "heatmap-opacity": 0.55, "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(8,127,140,0)", 0.3, "#b3e0e5", 0.6, "#47adb8", 1, "#065E67"] } });
          m.addLayer({ id: "opportunity", type: "circle", source: "agg", filter: ["has", "opportunity_score"], paint: { "circle-radius": ["interpolate", ["linear"], ["get", "opportunity_score"], 0, 6, 100, 26], "circle-color": "#f2a600", "circle-opacity": 0.35, "circle-stroke-color": "#B54708", "circle-stroke-width": 1 } });
          m.addLayer({ id: "forecast", type: "circle", source: "agg", filter: ["has", "forecast"], paint: { "circle-radius": ["interpolate", ["linear"], ["get", "forecast"], 0, 4, 50, 22], "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#101D30", "circle-stroke-width": 2, "circle-stroke-opacity": 0.7 } });
          m.addLayer({ id: "conflicts", type: "line", source: "conf", paint: { "line-color": ["match", ["get", "severity"], "high", "#B42318", "medium", "#B54708", "#64748B"], "line-width": 2, "line-dasharray": [2, 1] } });
          m.addLayer({ id: "clusters", type: "circle", source: "ev", filter: ["has", "point_count"], paint: { "circle-color": "#087F8C", "circle-opacity": 0.85, "circle-stroke-color": "#fff", "circle-stroke-width": 2, "circle-radius": ["step", ["get", "point_count"], 12, 10, 16, 50, 22] } });
          m.addLayer({ id: "points", type: "circle", source: "ev", filter: ["!", ["has", "point_count"]], paint: { "circle-radius": 6, "circle-color": ["case", ["get", "competitor"], "#f47230", "#2563EB"], "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
          m.addLayer({ id: "country-hit", type: "circle", source: "agg", paint: { "circle-radius": 10, "circle-opacity": 0 } });
          m.on("click", "clusters", async (e: any) => {
            const ft = e.features[0];
            const z = await (m.getSource("ev") as any).getClusterExpansionZoom(ft.properties.cluster_id);
            m.easeTo({ center: ft.geometry.coordinates, zoom: z });
          });
          m.on("click", "points", (e: any) => setSelected(e.features[0].properties as EventProps));
          m.on("click", "country-hit", (e: any) => setCountry(e.features[0].properties.country));
          ["clusters", "points", "country-hit"].forEach((l) => {
            m.on("mouseenter", l, () => (m.getCanvas().style.cursor = "pointer"));
            m.on("mouseleave", l, () => (m.getCanvas().style.cursor = ""));
          });
          setReady(true);
        });
        map.current = m;
      } catch (e) {
        setMapErr((e as Error).message || "WebGL is unavailable in this browser.");
      }
    })();
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, [world]);

  // projection
  useEffect(() => { if (ready) map.current.setProjection({ type: f.projection === "globe" ? "globe" : "mercator" }); }, [ready, f.projection]);

  // data
  useEffect(() => {
    if (!ready) return;
    const fc = feats.data?.data ?? { type: "FeatureCollection", features: [] };
    // "Event clusters" shows all tracked editions; "Competitor layer" alone shows only competitor editions.
    const visible = fc.features.filter((x) => layers.has("events") || (layers.has("competitors") && x.properties.competitor));
    map.current.getSource("ev").setData({ type: "FeatureCollection", features: visible });
    map.current.getSource("evraw").setData(fc);
    const a = agg.data?.data;
    map.current.getSource("agg").setData({ type: "FeatureCollection", features: (a?.countries ?? []).map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lng, c.lat] }, properties: Object.fromEntries(Object.entries(c).filter(([, v]) => v !== null && v !== undefined)) })) });
    map.current.getSource("conf").setData({ type: "FeatureCollection", features: (a?.conflicts ?? []).map((c) => ({ type: "Feature", geometry: { type: "LineString", coordinates: [c.a, c.b] }, properties: { severity: c.severity, label: c.label } })) });
    const vis = (id: string, on: boolean) => map.current.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("density", layers.has("density")); vis("opportunity", layers.has("opportunity")); vis("forecast", layers.has("forecast")); vis("conflicts", layers.has("conflicts"));
  }, [ready, feats.data, agg.data, f.layers]); // eslint-disable-line react-hooks/exhaustive-deps

  // country focus
  useEffect(() => {
    if (!ready || !f.country) return;
    const c = agg.data?.data.countries.find((x) => x.country === f.country);
    if (c) map.current.flyTo({ center: [c.lng, c.lat], zoom: 4 });
  }, [ready, f.country, agg.data]);

  const toggleLayer = (l: LayerId) => { const n = new Set(layers); if (n.has(l)) n.delete(l); else n.add(l); setF({ layers: Array.from(n).join(",") }); };

  const exportPng = useCallback(() => {
    try {
      const url = map.current.getCanvas().toDataURL("image/png");
      const a = document.createElement("a"); a.href = url; a.download = `eventra-map${year ? `-${year}` : ""}.png`; a.click();
    } catch (e) { toast.error("Export failed", (e as Error).message); }
  }, [toast, year]);

  return (
    <>
      <PageHeader title="Global map" subtitle="Venue coordinates come only from recorded sources. Events without coordinates are not placed on the map."
        crumbs={[{ label: "Market" }, { label: "Global map" }]}
        actions={<>
          <div role="group" aria-label="Projection" className="inline-flex rounded-lg border border-line bg-white p-0.5">
            {[["mercator", "2D", MapIcon], ["globe", "Globe", Globe2]].map(([id, label, Icon]: any) => (
              <button key={id} aria-pressed={f.projection === id} onClick={() => setF({ projection: id })}
                className={cx("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-label font-medium focus-ring", f.projection === id ? "bg-canvas text-ink" : "text-muted")}><Icon className="h-3.5 w-3.5" />{label}</button>
            ))}
          </div>
          <Button icon={<Download className="h-4 w-4" />} onClick={exportPng} disabled={!ready}>PNG</Button>
          <Button icon={<Download className="h-4 w-4" />} disabled={!feats.data} onClick={() => saveText("eventra-map.geojson", JSON.stringify(feats.data?.data), "application/geo+json")}>GeoJSON</Button>
        </>} />
      <FilterBar onReset={reset}>
        <SectorSelect value={f.sector} onChange={(sector) => setF({ sector })} />
        <OrganiserSelect value={f.organiser} onChange={(organiser) => setF({ organiser })} />
        <CountrySelect value={f.country} onChange={(c) => { setF({ country: c }); if (c) setCountry(c); }} label="Drill into country" />
      </FilterBar>
      <div className="grid gap-4 xl:grid-cols-[1fr_260px]">
        <Card className="overflow-hidden">
          <div className="relative h-[560px]">
            {mapErr ? <EmptyState illustration="map" title="Map can't render" body={`${mapErr} Use the country breakdown instead.`} /> : <div ref={box} className="absolute inset-0" role="application" aria-label="Interactive event map" />}
            {(feats.isLoading || agg.isLoading) && <div className="absolute left-3 top-3 rounded-md bg-white/90 px-2 py-1 shadow-card"><Spinner label="Loading layers" /></div>}
            {(feats.isError || agg.isError) && <div className="absolute inset-x-3 top-3"><Notice tone="danger">{(feats.error ?? agg.error)?.message}</Notice></div>}
          </div>
          {years && (
            <div className="flex items-center gap-3 border-t border-line px-4 py-3">
              <label htmlFor="yr" className="text-label font-medium text-muted">Year</label>
              <input id="yr" type="range" min={years.min} max={years.max} value={year ?? years.max} onChange={(e) => setF({ year: e.target.value })} className="flex-1 accent-teal" />
              <span className="w-12 text-right text-body font-semibold tabular">{year}</span>
              {year && year > new Date().getFullYear() && <Badge tone="navy">Includes forecast</Badge>}
            </div>
          )}
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Layers" />
            <div className="space-y-2 p-4">
              {LAYERS.map(([id, label]) => <Checkbox key={id} label={label} checked={layers.has(id)} onChange={() => toggleLayer(id)} />)}
            </div>
            <div className="space-y-1 border-t border-line px-4 py-3 text-label text-muted">
              <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-brand" />Tracked event</p>
              <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: "#f47230" }} />Competitor event</p>
              <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-teal" />Cluster (click to zoom)</p>
              <p className="flex items-center gap-2"><span className="h-0.5 w-4 border-t-2 border-dashed border-danger" />Date conflict</p>
            </div>
          </Card>
          {agg.data && (
            <Card className="p-4 text-label text-muted">
              <p><b className="text-ink">{num(feats.data?.data.features.length)}</b> geocoded editions shown.</p>
              {agg.data.data.ungeocoded > 0 && <p className="mt-1">{agg.data.data.ungeocoded} editions have no verified coordinates and are not mapped. <Link className="link" href="/events">See them in the table</Link>.</p>}
            </Card>
          )}
        </div>
      </div>
      <Drawer open={!!selected} onClose={() => setSelected(null)} title={selected?.name ?? ""}>
        {selected && <div className="space-y-4">
          <KeyValue items={[
            { k: "Organiser", v: selected.organiser }, { k: "Sector", v: selected.sector ?? "—" },
            { k: "Dates", v: <DateCell start={selected.start_date} end={selected.end_date} /> }, { k: "Location", v: `${selected.city ? selected.city + ", " : ""}${countryName(selected.country)}` },
            { k: "Coordinate source", v: selected.geo_source }, { k: "Competitor", v: String(selected.competitor) === "true" ? "Yes" : "No" },
          ]} />
          <Link className="link" href={`/events/${selected.event_id}`}>Open event</Link>
        </div>}
      </Drawer>
      <CountryDrawer country={country} year={year} sector={f.sector} onClose={() => setCountry(null)} />
    </>
  );
}

function CountryDrawer({ country, year, sector, onClose }: { country: string | null; year?: number; sector: string; onClose: () => void }) {
  const q = useWsQuery<CountryDetail>(country ? `/map/countries/${country}` : null, { year, sector });
  const d = q.data?.data;
  return (
    <Drawer open={!!country} onClose={onClose} title={country ? countryName(country) : ""}>
      {q.isLoading ? <Spinner /> : q.isError ? <Notice tone="danger">{q.error.message}</Notice> : d && (
        <div className="space-y-5">
          <KeyValue cols={3} items={[{ k: "Editions", v: num(d.events) }, { k: "Organisers", v: num(d.organisers) }, { k: "Opportunity score", v: d.opportunity_score == null ? "Insufficient evidence" : num(d.opportunity_score) }]} />
          <div><h3 className="mb-1 text-body font-semibold">By sector</h3><ul className="space-y-0.5 text-body">{d.sectors.map((s) => <li key={s.sector} className="flex justify-between"><span>{s.sector}</span><span className="tabular">{s.count}</span></li>)}</ul></div>
          <div><h3 className="mb-1 text-body font-semibold">By city</h3><ul className="space-y-0.5 text-body">{d.cities.map((s) => <li key={s.city} className="flex justify-between"><span>{s.city}</span><span className="tabular">{s.count}</span></li>)}</ul></div>
          <div><h3 className="mb-1 text-body font-semibold">Upcoming</h3>{d.upcoming.length === 0 ? <p className="text-body text-muted">None.</p> : <ul className="space-y-1">{d.upcoming.map((u) => <li key={u.event_id}><Link className="link" href={`/events/${u.event_id}`}>{u.name}</Link> <span className="text-label text-muted"><DateCell start={u.start_date} end={u.end_date} /></span></li>)}</ul>}</div>
          <div className="flex gap-3"><Link className="link" href={`/events?country=${d.country}`}>All events in {countryName(d.country)}</Link><Link className="link" href={`/opportunities?country=${d.country}`}>Opportunity screen</Link></div>
          <StatusBadge status="synthetic" label="Demo figures are synthetic" />
        </div>
      )}
    </Drawer>
  );
}
