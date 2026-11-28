"use client";

import { Hourglass } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useFeature } from "@/lib/features";
import { Badge, Card, PageHeader } from "./ui";

/** Full-page placeholder for a module whose backend isn't available yet. */
export function ComingSoonPage({ label }: { label: string }) {
  return (
    <>
      <PageHeader title={label} />
      <Card>
        <div className="flex flex-col items-center px-6 py-16 text-center">
          <div className="mb-4 rounded-full bg-teal-50 p-4"><Hourglass className="h-8 w-8 text-teal" aria-hidden /></div>
          <Badge tone="teal">Coming soon</Badge>
          <h2 className="mt-3 text-section font-semibold text-ink">{label} is coming soon</h2>
          <p className="mt-2 max-w-md text-body text-muted">This module is designed and on the way. It will switch on here automatically once its service is available.</p>
          <Link href="/dashboard" className="link mt-5">Back to dashboard</Link>
        </div>
      </Card>
    </>
  );
}

/** Inline placeholder for a section or control inside a live page. */
export function ComingSoonInline({ label, compact }: { label: string; compact?: boolean }) {
  return (
    <div className={compact ? "inline-flex items-center gap-1.5 text-label text-muted" : "flex items-center gap-2 rounded-lg border border-dashed border-line bg-canvas/50 px-4 py-6 text-body text-muted"}>
      <Hourglass className="h-4 w-4 text-teal" aria-hidden />{label}<Badge tone="teal">Coming soon</Badge>
    </div>
  );
}

/** Renders children only when the feature is live; otherwise the fallback (default: nothing). */
export function Live({ feature, children, fallback = null }: { feature: string; children: ReactNode; fallback?: ReactNode }) {
  return <>{useFeature(feature) ? children : fallback}</>;
}
