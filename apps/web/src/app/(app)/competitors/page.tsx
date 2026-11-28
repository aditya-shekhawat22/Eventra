"use client";

import { GitCompare, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Freshness, RecordFlags, SourceLink } from "@/components/domain";
import { ComingSoonInline } from "@/components/coming-soon";
import { OrganiserForm } from "@/components/organiser-form";
import { adaptOrganiser } from "@/lib/adapters";
import { useLiveFeatures } from "@/lib/features";
import { useToast } from "@/components/toast";
import { Button, Card, EmptyState, Field, FilterBar, Input, PageHeader, Pager, QueryState, Select, Table, Td, Th, useCursorPager, useDisclosure } from "@/components/ui";
import { countryName } from "@/lib/countries";
import { num, titleCase } from "@/lib/format";
import { useDebounced, useUrlFilters, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

type Organiser = {
  id: string; name: string; aliases: string[]; website?: string | null; type?: string | null; status: string; hq_country?: string | null;
  tracked_events: number; last_checked_at?: string | null; verification_status?: string | null; synthetic?: boolean;
};

const DEFAULTS = { q: "", status: "active", type: "" };

export default function CompetitorsPage() {
  const { can } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [f, setF, reset] = useUrlFilters(DEFAULTS);
  const [search, setSearch] = useState(f.q);
  const dq = useDebounced(search);
  useEffect(() => { if (dq !== f.q) setF({ q: dq }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const pager = useCursorPager();
  useEffect(() => pager.reset(), [f.q, f.status, f.type]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = useLiveFeatures();
  const full = live.has("competitors.full");
  const canCompare = live.has("competitors.compare");
  const detail = live.has("competitors.detail");
  const q = useWsQuery<Organiser[]>("/organisers", full ? { ...f, cursor: pager.cursor, limit: 25 } : { limit: 100 });
  const [sel, setSel] = useState<string[]>([]);
  const create = useDisclosure();

  return (
    <>
      <PageHeader title="Competitor intelligence" subtitle="Organiser profiles, portfolios and reviewed, evidence-backed claims."
        crumbs={[{ label: "Market" }, { label: "Competitors" }]}
        actions={<>
          {canCompare && <Button icon={<GitCompare className="h-4 w-4" />} disabled={sel.length < 2} onClick={() => router.push(`/competitors/compare?ids=${sel.join(",")}`)}>Compare portfolios{sel.length ? ` (${sel.length})` : ""}</Button>}
          {can("write") && live.has("competitors.create") && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={create.onOpen}>New competitor</Button>}
        </>} />
      {!full ? <div className="mb-4"><ComingSoonInline label="Search, status and type filters · profiles, claims, SWOT and portfolio comparison" /></div> : <FilterBar onReset={() => { reset(); setSearch(""); }}>
        <Field label="Search" htmlFor="org-q"><Input id="org-q" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or alias" className="w-56" /></Field>
        <Field label="Status" htmlFor="org-status"><Select id="org-status" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
          <option value="">All</option><option value="active">Active</option><option value="archived">Archived</option></Select></Field>
        <Field label="Type" htmlFor="org-type"><Select id="org-type" value={f.type} onChange={(e) => setF({ type: e.target.value })}>
          <option value="">Any type</option><option value="organiser">Organiser</option><option value="association">Association</option><option value="venue_operator">Venue operator</option><option value="media">Media</option></Select></Field>
      </FilterBar>}
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0}
          empty={<EmptyState illustration="search" title="No competitors found" body="Add a competitor profile or clear your filters." action={can("write") ? <Button variant="primary" onClick={create.onOpen}>New competitor</Button> : undefined} />}>
          {(raw) => { const d = { ...raw, data: raw.data.map(adaptOrganiser) as Organiser[] }; return (<>
            <Table caption="Competitors">
              <thead><tr>{canCompare && <Th className="w-10"><span className="sr-only">Select</span></Th>}<Th>Name</Th><Th>Type</Th><Th>HQ</Th><Th>Website</Th><Th className="text-right">Tracked events</Th><Th>Status</Th><Th>Last checked</Th></tr></thead>
              <tbody>{d.data.map((o) => (
                <tr key={o.id} className="hover:bg-canvas/60">
                  {canCompare && <Td><input type="checkbox" className="h-4 w-4 accent-teal focus-ring" aria-label={`Select ${o.name}`} checked={sel.includes(o.id)}
                    disabled={!sel.includes(o.id) && sel.length >= 4} onChange={() => setSel((s) => s.includes(o.id) ? s.filter((x) => x !== o.id) : [...s, o.id])} /></Td>}
                  <Td>{detail ? <Link href={`/competitors/${o.id}`} className="font-medium hover:underline focus-ring rounded">{o.name}</Link> : <span className="font-medium">{o.name}</span>}{o.aliases.length > 0 && <p className="text-label text-muted">aka {o.aliases.join(", ")}</p>}</Td>
                  <Td>{titleCase(o.type) || "—"}</Td><Td>{countryName(o.hq_country)}</Td><Td><SourceLink url={o.website} /></Td>
                  <Td className="text-right tabular">{num(o.tracked_events)}</Td>
                  <Td><span className="flex gap-1">{o.status === "archived" && <RecordFlags verification="archived" />}<RecordFlags verification={o.verification_status} synthetic={o.synthetic} /></span></Td>
                  <Td><Freshness at={o.last_checked_at} /></Td>
                </tr>
              ))}</tbody>
            </Table>
            <Pager pager={pager} nextCursor={d.meta?.next_cursor} total={d.meta?.total} shown={d.data.length} />
          </>); }}
        </QueryState>
      </Card>
      <OrganiserForm open={create.open} onClose={create.onClose} onSaved={(id) => { toast.ok("Competitor created"); router.push(`/competitors/${id}`); }} />
    </>
  );
}
