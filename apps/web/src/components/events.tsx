"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { DateCell } from "./domain";
import { Button } from "./ui";
import { countryName } from "@/lib/countries";

export type EventRow = {
  id: string; edition_id: string | null; name: string; edition_label?: string | null; start_date?: string | null; end_date?: string | null;
  country?: string | null; city?: string | null; organiser_id: string; organiser: string; sector_id?: string | null; sector?: string | null;
  status?: string | null; verification_status?: string | null; last_checked_at?: string | null; stale?: boolean; synthetic?: boolean;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function EventCalendar({ rows, renderBadge }: { rows: EventRow[]; renderBadge?: (r: EventRow) => ReactNode }) {
  const first = rows.find((r) => r.start_date)?.start_date;
  const [cursor, setCursor] = useState(() => {
    const t = first ? new Date(first + "T00:00:00Z") : new Date();
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() };
  });
  const days = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
  const offset = (new Date(Date.UTC(cursor.y, cursor.m, 1)).getUTCDay() + 6) % 7; // Monday first
  const monthStart = `${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}-01`;
  const monthEnd = `${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}-${String(days).padStart(2, "0")}`;
  const inMonth = useMemo(() => rows.filter((r) => r.start_date && r.end_date && r.start_date <= monthEnd && r.end_date >= monthStart), [rows, monthStart, monthEnd]);
  const byDay = (d: number) => {
    const iso = `${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return inMonth.filter((r) => r.start_date! <= iso && r.end_date! >= iso);
  };
  const shift = (n: number) => setCursor((c) => { const m = c.m + n; return { y: c.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 }; });
  return (
    <div className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[16px] font-semibold">{MONTHS[cursor.m]} {cursor.y}</h2>
        <div className="flex gap-2"><Button size="sm" onClick={() => shift(-1)}>Previous</Button><Button size="sm" onClick={() => shift(1)}>Next</Button></div>
      </div>
      <div className="hidden grid-cols-7 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid" role="grid" aria-label={`${MONTHS[cursor.m]} ${cursor.y}`}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} role="columnheader" className="bg-canvas px-2 py-1 text-label font-semibold text-muted">{d}</div>)}
        {Array.from({ length: offset }).map((_, i) => <div key={`o${i}`} className="min-h-[96px] bg-white/60" />)}
        {Array.from({ length: days }).map((_, i) => {
          const items = byDay(i + 1);
          return (
            <div key={i} role="gridcell" className="min-h-[96px] bg-white p-1.5">
              <p className="text-label font-medium text-muted">{i + 1}</p>
              <ul className="mt-1 space-y-0.5">
                {items.slice(0, 3).map((r) => (
                  <li key={r.edition_id ?? r.id}>
                    <Link href={`/events/${r.id}`} title={`${r.name} · ${r.organiser}`}
                      className="block truncate rounded bg-teal-50 px-1 text-[11px] font-medium text-teal-700 hover:bg-teal-100 focus-ring">{r.name}</Link>
                  </li>
                ))}
                {items.length > 3 && <li className="text-[11px] text-muted">+{items.length - 3} more</li>}
              </ul>
            </div>
          );
        })}
      </div>
      {/* Mobile / accessible list alternative */}
      <ul className="divide-y divide-line md:hidden">
        {inMonth.length === 0 ? <li className="py-6 text-center text-body text-muted">No editions this month.</li> : inMonth.map((r) => (
          <li key={r.edition_id ?? r.id} className="py-2">
            <Link href={`/events/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
            <p className="text-label text-muted"><DateCell start={r.start_date} end={r.end_date} /> · {countryName(r.country)} {renderBadge?.(r)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

