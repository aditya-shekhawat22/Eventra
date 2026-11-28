"use client";

import { CalendarDays, Download, GitCompare, List, Plus, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CountrySelect, DateCell, DateRangeFields, Freshness, OrganiserSelect, RecordFlags, SavedViews, SectorSelect, useSectors } from "@/components/domain";
import { ComingSoonInline } from "@/components/coming-soon";
import { EventCalendar, type EventRow } from "@/components/events";
import { adaptEventRow } from "@/lib/adapters";
import { useLiveFeatures } from "@/lib/features";
import { useToast } from "@/components/toast";
import {
  Button, Card, Dialog, EmptyState, Field, FilterBar, Input, Notice, PageHeader, Pager, QueryState, Select, Table, Td, Th, cx,
  useCursorPager, useDisclosure,
} from "@/components/ui";
import { download, wsPath } from "@/lib/api";
import { COUNTRY_OPTIONS, countryName } from "@/lib/countries";
import { useDebounced, useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

const DEFAULTS = { q: "", sector: "", country: "", organiser: "", status: "", verification: "", from: "", to: "", view: "" };

export default function EventsPage() {
  const { can, slug } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [f, setF, reset] = useUrlFilters(DEFAULTS);
  const [search, setSearch] = useState(f.q);
  useEffect(() => setSearch(f.q), [f.q]);
  const dq = useDebounced(search, 300);
  useEffect(() => { if (dq !== f.q) setF({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const pager = useCursorPager();
  const { view, ...filters } = f;
  const filterKey = JSON.stringify(filters);
  useEffect(() => pager.reset(), [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const calendar = view === "calendar";
  const live = useLiveFeatures();
  const full = live.has("events.full");
  const canCompare = live.has("events.compare");
  const q = useWsQuery<EventRow[]>("/events", full
    ? { ...filters, cursor: calendar ? "" : pager.cursor, limit: calendar ? 500 : 25 }
    : { q: filters.q, country: filters.country, cursor: calendar ? "" : pager.cursor, limit: calendar ? 100 : 25 });
  const [selected, setSelected] = useState<string[]>([]);
  const create = useDisclosure();
  const [exporting, setExporting] = useState(false);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));
  const href = (r: EventRow) => `/events/${r.id}${r.edition_id ? `?edition=${r.edition_id}` : ""}`;

  return (
    <>
      <PageHeader title="Global exhibition database" subtitle="Canonical events and their editions, with verification and freshness."
        crumbs={[{ label: "Market" }, { label: "Events" }]}
        actions={<>
          {canCompare && <Button icon={<GitCompare className="h-4 w-4" />} disabled={selected.length < 2}
            title={selected.length < 2 ? "Select 2–4 events to compare" : undefined}
            onClick={() => router.push(`/events/compare?ids=${selected.join(",")}`)}>Compare{selected.length ? ` (${selected.length})` : ""}</Button>}
          {live.has("events.export") && <Button icon={<Download className="h-4 w-4" />} loading={exporting} onClick={async () => {
            setExporting(true);
            try { await download(wsPath(slug, "/events/export.csv"), "events.csv", filters); }
            catch (e) { toast.error("Export failed", (e as Error).message); }
            finally { setExporting(false); }
          }}>Export CSV</Button>}
          {can("import") && live.has("events.import") && <Link href="/events/import" className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-4 text-body font-medium hover:bg-canvas focus-ring"><Upload className="h-4 w-4" />Import CSV</Link>}
          {can("write") && live.has("events.create") && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={create.onOpen}>New event</Button>}
        </>} />

      <FilterBar onReset={() => { reset(); setSearch(""); }}>
        <Field label="Search" htmlFor="ev-q"><Input id="ev-q" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, alias, city…" className="w-56" /></Field>
        <CountrySelect value={f.country} onChange={(country) => setF({ country })} />
        {!full && <div className="self-center"><ComingSoonInline compact label="Sector, organiser, status, verification and date filters" /></div>}
        {full && <><SectorSelect value={f.sector} onChange={(sector) => setF({ sector })} />
        <OrganiserSelect value={f.organiser} onChange={(organiser) => setF({ organiser })} />
        <Field label="Status" htmlFor="ev-status">
          <Select id="ev-status" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
            <option value="">Any status</option><option value="upcoming">Upcoming</option><option value="SCHEDULED">Scheduled</option>
            <option value="POSTPONED">Postponed</option><option value="CANCELLED">Cancelled</option><option value="COMPLETED">Completed</option>
          </Select>
        </Field>
        <Field label="Verification" htmlFor="ev-ver">
          <Select id="ev-ver" value={f.verification} onChange={(e) => setF({ verification: e.target.value })}>
            <option value="">Any</option><option value="verified">Verified</option><option value="unverified">Unverified</option><option value="stale">Stale</option>
          </Select>
        </Field>
        <DateRangeFields from={f.from} to={f.to} onChange={setF} idPrefix="ev" />
        <SavedViews module="events" current={filters} onApply={(v) => setF({ ...DEFAULTS, ...v })} /></>}
      </FilterBar>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="View" className="inline-flex rounded-lg border border-line bg-white p-0.5">
          {[{ id: "", label: "Table", icon: List }, { id: "calendar", label: "Calendar", icon: CalendarDays }].map((v) => (
            <button key={v.id} aria-pressed={view === v.id} onClick={() => setF({ view: v.id })}
              className={cx("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-label font-medium focus-ring", view === v.id ? "bg-canvas text-ink" : "text-muted")}>
              <v.icon className="h-3.5 w-3.5" />{v.label}
            </button>
          ))}
        </div>
        {selected.length > 0 && <p className="text-label text-muted">{selected.length} selected for comparison (max 4) · <button className="link" onClick={() => setSelected([])}>clear</button></p>}
      </div>

      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0}
          empty={<EmptyState illustration="search" title="No events match"
            body={Object.values(filters).some(Boolean) ? "Try clearing filters or widening the date range." : "Import a CSV or add your first event to get started."}
            action={can("import") ? <Link href="/events/import" className="link">Import events</Link> : undefined} />}>
          {(raw) => { const d = { ...raw, data: raw.data.map(adaptEventRow) as EventRow[] }; return calendar ? <EventCalendar rows={d.data} /> : (
            <>
              <Table caption="Events">
                <thead><tr>
                  {canCompare && <Th className="w-10"><span className="sr-only">Select</span></Th>}
                  <Th>Event</Th><Th>Dates</Th><Th>Location</Th><Th>Organiser</Th><Th>Sector</Th><Th>Status</Th><Th>Freshness</Th>
                </tr></thead>
                <tbody>
                  {d.data.map((r) => (
                    <tr key={r.edition_id ?? r.id} className="cursor-pointer hover:bg-canvas/60" onClick={() => router.push(href(r))}>
                      {canCompare && <Td onClick={(e: any) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${r.name} for comparison`} className="h-4 w-4 accent-teal focus-ring"
                          checked={selected.includes(r.id)} disabled={!selected.includes(r.id) && selected.length >= 4} onChange={() => toggle(r.id)} />
                      </Td>}
                      <Td>
                        <Link href={href(r)} className="font-medium text-ink hover:underline focus-ring rounded" onClick={(e) => e.stopPropagation()}>{r.name}</Link>
                        {r.edition_label && <p className="text-label text-muted">{r.edition_label}</p>}
                      </Td>
                      <Td><DateCell start={r.start_date} end={r.end_date} /></Td>
                      <Td className="whitespace-nowrap">{r.city ? `${r.city}, ` : ""}{countryName(r.country)}</Td>
                      <Td>{r.organiser}</Td>
                      <Td>{r.sector ?? "—"}</Td>
                      <Td><RecordFlags verification={r.verification_status} stale={r.stale} synthetic={r.synthetic} /></Td>
                      <Td><Freshness at={r.last_checked_at} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pager pager={pager} nextCursor={d.meta?.next_cursor} total={d.meta?.total} shown={d.data.length} />
            </>
          ); }}
        </QueryState>
      </Card>
      <CreateEventDialog open={create.open} onClose={create.onClose} onCreated={(id) => { toast.ok("Event created", "It stays unverified until reviewed."); router.push(`/events/${id}`); }} />
    </>
  );
}

function CreateEventDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const sectors = useSectors();
  const orgs = useWsQuery<{ id: string; name: string }[]>("/organisers", { fields: "lite", limit: 500 });
  const blank = { name: "", organiser_id: "", sector_id: "", canonical_url: "", start_date: "", end_date: "", timezone: "", city: "", country: "", venue_name: "" };
  const [f, setF] = useState(blank);
  useEffect(() => { if (!open) setF(blank); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useWsMutation<any, { data: { id: string } }>("POST", "/events", { onSuccess: (r) => { onClose(); onCreated(r.data.id); } });
  const fe = m.error?.fieldErrors ?? {};
  const dateErr = f.start_date && f.end_date && f.end_date < f.start_date ? "End date is before start date" : undefined;
  const tzs = useMemo(() => { try { return (Intl as any).supportedValuesOf("timeZone") as string[]; } catch { return []; } }, []);
  return (
    <Dialog open={open} onClose={onClose} title="New event" description="Creates an unverified event with a first edition. Dates are inclusive local dates." size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={m.isPending} disabled={!f.name.trim() || !f.organiser_id || !!dateErr}
          onClick={() => m.mutate(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === "" ? null : v])))}>Create event</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && !Object.keys(fe).length && <div className="sm:col-span-2"><Notice tone="danger">{m.error.message}</Notice></div>}
        <div className="sm:col-span-2"><Field label="Event name" htmlFor="ne-name" required error={fe.name}><Input id="ne-name" value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <Field label="Organiser" htmlFor="ne-org" required error={fe.organiser_id}>
          <Select id="ne-org" value={f.organiser_id} onChange={(e) => setF({ ...f, organiser_id: e.target.value })}>
            <option value="">Choose…</option>{orgs.data?.data.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        <Field label="Sector" htmlFor="ne-sector" error={fe.sector_id}>
          <Select id="ne-sector" value={f.sector_id} onChange={(e) => setF({ ...f, sector_id: e.target.value })}>
            <option value="">Unclassified</option>{sectors.data?.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <div className="sm:col-span-2"><Field label="Official website" htmlFor="ne-url" error={fe.canonical_url} hint="https:// only"><Input id="ne-url" type="url" value={f.canonical_url} onChange={(e) => setF({ ...f, canonical_url: e.target.value })} placeholder="https://" /></Field></div>
        <Field label="Start date" htmlFor="ne-start" error={fe.start_date}><Input id="ne-start" type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
        <Field label="End date" htmlFor="ne-end" error={fe.end_date ?? dateErr}><Input id="ne-end" type="date" value={f.end_date} min={f.start_date || undefined} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>
        <Field label="Timezone (IANA)" htmlFor="ne-tz" error={fe.timezone}>
          <Select id="ne-tz" value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>
            <option value="">Unknown</option>{tzs.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="Venue" htmlFor="ne-venue" error={fe.venue_name}><Input id="ne-venue" value={f.venue_name} onChange={(e) => setF({ ...f, venue_name: e.target.value })} /></Field>
        <Field label="City" htmlFor="ne-city" error={fe.city}><Input id="ne-city" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <Field label="Country" htmlFor="ne-country" error={fe.country}>
          <Select id="ne-country" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>
            <option value="">Unknown</option>{COUNTRY_OPTIONS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}
