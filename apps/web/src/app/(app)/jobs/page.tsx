"use client";

import { RefreshCw } from "lucide-react";
import { type Job } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Button, Card, EmptyState, Field, FilterBar, PageHeader, Pager, ProgressBar, QueryState, Select, StatusBadge, Table, Td, Th, useCursorPager } from "@/components/ui";
import { dateTime, titleCase } from "@/lib/format";
import { useUrlFilters, useWsMutation, useWsQuery } from "@/lib/hooks";
import { useSession } from "@/lib/session";

const KINDS = ["import", "source_run", "document_parse", "ocr", "embedding", "research", "forecast", "report_export", "conflict_recompute", "alert_match", "backup", "workspace_delete"];

export default function JobsPage() {
  const { can } = useSession();
  const toast = useToast();
  const [f, setF, reset] = useUrlFilters({ status: "", kind: "" });
  const pager = useCursorPager();
  const q = useWsQuery<Job[]>("/jobs", { ...f, cursor: pager.cursor, limit: 50 }, {
    refetchInterval: (qq) => (qq.state.data?.data.some((j) => ["queued", "running"].includes(j.status)) ? 3000 : false),
  });
  const retry = useWsMutation<{ id: string }>("POST", (b) => `/jobs/${b.id}/retry`, { onSuccess: () => toast.ok("Job re-queued") });
  const cancel = useWsMutation<{ id: string }>("POST", (b) => `/jobs/${b.id}/cancel`, { onSuccess: () => toast.ok("Cancellation requested") });
  return (
    <>
      <PageHeader title="Jobs" subtitle="Durable background work: imports, source runs, parsing, OCR, research, forecasts and exports."
        crumbs={[{ label: "Monitoring" }, { label: "Jobs" }]} actions={<Button icon={<RefreshCw className="h-4 w-4" />} onClick={() => q.refetch()}>Refresh</Button>} />
      <FilterBar onReset={reset}>
        <Field label="Status" htmlFor="jb-st"><Select id="jb-st" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
          <option value="">Any</option>{["queued", "running", "succeeded", "failed", "cancelled"].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></Field>
        <Field label="Kind" htmlFor="jb-kind"><Select id="jb-kind" value={f.kind} onChange={(e) => setF({ kind: e.target.value })}>
          <option value="">Any</option>{KINDS.map((k) => <option key={k} value={k}>{titleCase(k)}</option>)}</Select></Field>
      </FilterBar>
      <Card>
        <QueryState q={q} isEmpty={(d) => d.data.length === 0} empty={<EmptyState title="No jobs" body="Jobs appear here when you import data, run a source, upload documents or start research." />}>
          {(d) => (<>
            <Table caption="Jobs">
              <thead><tr><Th>Kind</Th><Th>Status</Th><Th>Progress</Th><Th className="text-right">Attempts</Th><Th>Created</Th><Th>Finished</Th><Th>Error</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>{d.data.map((j) => (
                <tr key={j.id}>
                  <Td className="font-medium">{titleCase(j.kind)}<p className="text-label text-muted"><code>{j.id.slice(0, 8)}</code></p></Td>
                  <Td><StatusBadge status={j.status} /></Td>
                  <Td className="w-40">{j.status === "running" ? <ProgressBar value={j.progress ?? 0} label={`${j.kind} progress`} /> : j.message ? <span className="text-label text-muted">{j.message}</span> : "—"}</Td>
                  <Td className="text-right tabular">{j.attempts}{j.max_attempts ? `/${j.max_attempts}` : ""}</Td>
                  <Td className="whitespace-nowrap text-label">{dateTime(j.created_at)}</Td>
                  <Td className="whitespace-nowrap text-label">{dateTime(j.finished_at)}</Td>
                  <Td className="max-w-xs text-label text-danger">{j.error ?? ""}</Td>
                  <Td className="whitespace-nowrap text-right">
                    {j.status === "failed" && j.retryable && can("write") && <Button size="sm" loading={retry.isPending && retry.variables?.id === j.id} onClick={() => retry.mutate({ id: j.id })}>Retry</Button>}
                    {["queued", "running"].includes(j.status) && can("write") && <Button size="sm" variant="ghost" onClick={() => cancel.mutate({ id: j.id })}>Cancel</Button>}
                  </Td>
                </tr>
              ))}</tbody>
            </Table>
            <Pager pager={pager} nextCursor={d.meta?.next_cursor} shown={d.data.length} />
          </>)}
        </QueryState>
      </Card>
    </>
  );
}
