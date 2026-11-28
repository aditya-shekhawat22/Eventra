"use client";

import { CheckCircle2, Download, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { JobProgress, type Job } from "@/components/domain";
import { useToast } from "@/components/toast";
import { Badge, Button, Card, CardHeader, Field, KeyValue, Notice, PageHeader, PermissionDenied, Select, Table, Td, Th, cx } from "@/components/ui";
import { download, request, wsPath, type ApiError } from "@/lib/api";
import { bytes, num } from "@/lib/format";
import { useSession } from "@/lib/session";

type Target = { key: string; label: string; required: boolean; hint?: string };
type Preview = { id: string; filename: string; columns: string[]; sample_rows: Record<string, string>[]; targets: Target[]; suggested_mapping: Record<string, string> };
type Validation = { rows_total: number; valid: number; invalid: number; duplicates: number; errors: { row: number; field: string; message: string }[]; preview: Record<string, any>[] };

const STEPS = ["Upload", "Map columns", "Validate", "Import"] as const;

export default function ImportPage() {
  const { can, slug } = useSession();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState("events");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<Validation | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [result, setResult] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);

  if (!can("import")) return <PermissionDenied message="Only admins and analysts can import data." />;

  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e as ApiError); } finally { setBusy(false); } };

  const upload = () => run(async () => {
    const form = new FormData();
    form.append("file", file!);
    form.append("kind", kind);
    const r = await request<{ data: Preview }>(wsPath(slug, "/imports/preview"), { form });
    setPreview(r.data);
    setMapping(r.data.suggested_mapping);
    setStep(1);
  });
  const validate = () => run(async () => {
    const r = await request<{ data: Validation }>(wsPath(slug, `/imports/${preview!.id}/validate`), { body: { mapping } });
    setValidation(r.data);
    setStep(2);
  });
  const commit = () => run(async () => {
    const r = await request<{ data: { job_id: string } }>(wsPath(slug, `/imports/${preview!.id}/commit`), { body: {}, idempotencyKey: `import-${preview!.id}` });
    setJobId(r.data.job_id);
    setStep(3);
  });
  const missingRequired = preview?.targets.filter((t) => t.required && !mapping[t.key]) ?? [];

  return (
    <>
      <PageHeader title="Import CSV" subtitle="Imported rows become review candidates. Nothing is published until approved." crumbs={[{ label: "Events", href: "/events" }, { label: "Import" }]} />
      <ol className="mb-6 flex flex-wrap gap-2" aria-label="Import steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined}
            className={cx("flex items-center gap-2 rounded-full border px-3 py-1 text-label font-medium", i === step ? "border-teal bg-teal-50 text-teal-700" : i < step ? "border-ok/30 bg-ok-50 text-ok" : "border-line bg-white text-muted")}>
            <span className="tabular">{i + 1}</span>{s}
          </li>
        ))}
      </ol>
      {err && <div className="mb-4"><Notice tone="danger" title="Import error">{err.message}{Object.entries(err.fieldErrors).map(([k, v]) => <span key={k} className="block">{k}: {v}</span>)}</Notice></div>}

      {step === 0 && (
        <Card className="max-w-2xl">
          <CardHeader title="Upload a file" subtitle="CSV, UTF-8, up to 50 MB. Formulas in cells are neutralised." />
          <div className="space-y-4 p-4">
            <Field label="What are you importing?" htmlFor="imp-kind">
              <Select id="imp-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="events">Events & editions</option><option value="organisers">Organisers</option>
                <option value="metrics">Edition metrics</option><option value="participants">Exhibitors / sponsors</option>
              </Select>
            </Field>
            <label htmlFor="imp-file" className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-line bg-canvas/50 px-4 py-10 text-center hover:border-teal focus-within:ring-2 focus-within:ring-brand">
              <UploadCloud className="h-8 w-8 text-muted" aria-hidden />
              <span className="text-body font-medium">{file ? file.name : "Choose a CSV file"}</span>
              <span className="text-label text-muted">{file ? bytes(file.size) : "or drop it here"}</span>
              <input id="imp-file" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {file && file.size > 50 * 1024 * 1024 && <Notice tone="danger">File exceeds 50 MB.</Notice>}
            <div className="flex justify-end"><Button variant="primary" loading={busy} disabled={!file || file.size > 50 * 1024 * 1024} onClick={upload}>Upload and preview</Button></div>
          </div>
        </Card>
      )}

      {step === 1 && preview && (
        <div className="space-y-4">
          <Card>
            <CardHeader title="Map columns" subtitle={`${preview.filename} · ${preview.columns.length} columns detected`} />
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {preview.targets.map((t) => (
                <Field key={t.key} label={t.label} htmlFor={`map-${t.key}`} required={t.required} hint={t.hint}>
                  <Select id={`map-${t.key}`} value={mapping[t.key] ?? ""} onChange={(e) => setMapping({ ...mapping, [t.key]: e.target.value })}>
                    <option value="">— Not mapped —</option>{preview.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Sample rows" subtitle="First rows of the file as uploaded" />
            <Table caption="Sample rows">
              <thead><tr>{preview.columns.map((c) => <Th key={c}>{c}</Th>)}</tr></thead>
              <tbody>{preview.sample_rows.map((r, i) => <tr key={i}>{preview.columns.map((c) => <Td key={c} className="max-w-[200px] truncate">{r[c]}</Td>)}</tr>)}</tbody>
            </Table>
          </Card>
          <div className="flex justify-between">
            <Button onClick={() => setStep(0)}>Back</Button>
            <Button variant="primary" loading={busy} disabled={missingRequired.length > 0} title={missingRequired.length ? `Map: ${missingRequired.map((t) => t.label).join(", ")}` : undefined} onClick={validate}>Validate</Button>
          </div>
        </div>
      )}

      {step === 2 && validation && preview && (
        <div className="space-y-4">
          <Card className="p-4">
            <KeyValue cols={3} items={[
              { k: "Rows", v: num(validation.rows_total) }, { k: "Valid", v: <span className="text-ok">{num(validation.valid)}</span> },
              { k: "Invalid", v: <span className={validation.invalid ? "text-danger" : ""}>{num(validation.invalid)}</span> },
              { k: "Possible duplicates", v: num(validation.duplicates) },
            ]} />
          </Card>
          {validation.errors.length > 0 && (
            <Card>
              <CardHeader title="Row errors" subtitle="Invalid rows are skipped. Fix them in the source file and re-import."
                actions={<Button size="sm" icon={<Download className="h-4 w-4" />} onClick={() => download(wsPath(slug, `/imports/${preview.id}/errors.csv`), "import-errors.csv").catch((e) => toast.error("Download failed", e.message))}>Download errors</Button>} />
              <Table caption="Row errors">
                <thead><tr><Th>Row</Th><Th>Field</Th><Th>Problem</Th></tr></thead>
                <tbody>{validation.errors.slice(0, 100).map((e, i) => <tr key={i}><Td className="tabular">{e.row}</Td><Td>{e.field}</Td><Td>{e.message}</Td></tr>)}</tbody>
              </Table>
              {validation.errors.length > 100 && <p className="px-4 py-2 text-label text-muted">Showing first 100 of {validation.errors.length}. Download for the full list.</p>}
            </Card>
          )}
          <div className="flex justify-between">
            <Button onClick={() => setStep(1)}>Back to mapping</Button>
            <Button variant="primary" loading={busy} disabled={validation.valid === 0} onClick={commit}>Import {num(validation.valid)} valid rows</Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <Card className="max-w-2xl">
          <CardHeader title="Importing" />
          <div className="space-y-4 p-4">
            <JobProgress jobId={jobId} label="Import" onDone={setResult} />
            {result?.status === "succeeded" && (
              <div className="space-y-3">
                <Notice tone="ok" icon={<CheckCircle2 className="h-4 w-4" />} title="Import complete">Rows were staged as review candidates.</Notice>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(result.result ?? {}).map(([k, v]) => <Badge key={k}>{k.replace(/_/g, " ")}: {String(v)}</Badge>)}
                </div>
                <div className="flex gap-3"><Link href="/review" className="link">Open review queue</Link><button className="link" onClick={() => { setStep(0); setFile(null); setPreview(null); setValidation(null); setJobId(null); setResult(null); }}>Import another file</button></div>
              </div>
            )}
          </div>
        </Card>
      )}
    </>
  );
}
