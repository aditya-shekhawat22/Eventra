"use client";

// Rendered page image with layout regions overlaid. Bounding boxes are normalised 0..1 page
// coordinates as stored by the OCR/parse worker, so the overlay scales with the image.
import { useState } from "react";
import { wsPath } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cx } from "./ui";

export type Region = { id: string; type: "text" | "table" | "figure" | "title" | "handwriting" | string; bbox: [number, number, number, number]; text?: string; confidence?: number | null };
export type PageData = {
  page_number: number; text: string; confidence?: number | null; has_image: boolean; rotation?: number | null; deskew_angle?: number | null;
  language?: string | null; ocr: boolean; regions: Region[]; tables: { id: string; region_id?: string; rows: { text: string; confidence?: number | null }[][] }[];
  highlights: { region_id?: string | null; start: number; end: number }[]; sheet?: string | null; slide?: number | null; low_confidence_threshold?: number;
};

export function confTone(c?: number | null, threshold = 0.8) {
  if (c === null || c === undefined) return "border-slate-400";
  if (c < threshold - 0.2) return "border-danger bg-danger/10";
  if (c < threshold) return "border-warn bg-warn/10";
  return "border-teal/70";
}

export function PageCanvas({ documentId, page, activeRegion, onRegion, showRegions = true }: {
  documentId: string; page: PageData; activeRegion?: string | null; onRegion?: (id: string) => void; showRegions?: boolean;
}) {
  const { slug } = useSession();
  const [failed, setFailed] = useState(false);
  const hl = new Set(page.highlights.map((h) => h.region_id).filter(Boolean));
  if (!page.has_image || failed) return null;
  return (
    <div className="relative mx-auto w-full max-w-[760px] overflow-hidden rounded-lg border border-line bg-white shadow-card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={wsPath(slug, `/documents/${documentId}/pages/${page.page_number}/image`)} alt={`Page ${page.page_number} rendering`} className="block w-full" onError={() => setFailed(true)} />
      {showRegions && page.regions.map((r) => {
        const [x0, y0, x1, y1] = r.bbox;
        return (
          <button key={r.id} type="button" onClick={() => onRegion?.(r.id)} aria-label={`${r.type} region${r.confidence != null ? `, confidence ${Math.round(r.confidence * 100)}%` : ""}`}
            title={r.confidence != null ? `${r.type} · ${Math.round(r.confidence * 100)}% confidence` : r.type}
            className={cx("absolute border-2 focus-ring", confTone(r.confidence, page.low_confidence_threshold), hl.has(r.id) && "!border-brand !bg-brand/20", activeRegion === r.id && "ring-2 ring-brand")}
            style={{ left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` }} />
        );
      })}
    </div>
  );
}

/** Page text with citation highlights (character offsets). */
export function HighlightedText({ text, highlights }: { text: string; highlights: { start: number; end: number }[] }) {
  if (!highlights.length) return <p className="whitespace-pre-wrap text-body leading-6 text-ink">{text || <span className="text-muted">No text extracted from this page.</span>}</p>;
  const hs = [...highlights].sort((a, b) => a.start - b.start);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  hs.forEach((h, i) => {
    if (h.start > pos) parts.push(text.slice(pos, h.start));
    parts.push(<mark key={i} id={i === 0 ? "cite-anchor" : undefined} className="rounded bg-yellow-200 px-0.5 text-ink">{text.slice(Math.max(h.start, pos), h.end)}</mark>);
    pos = Math.max(pos, h.end);
  });
  if (pos < text.length) parts.push(text.slice(pos));
  return <p className="whitespace-pre-wrap text-body leading-6 text-ink">{parts}</p>;
}
