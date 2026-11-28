"use client";

import { Suspense } from "react";
import { AppShell } from "@/components/shell";
import { SkeletonRows } from "@/components/ui";
import { SessionProvider } from "@/lib/session";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <AppShell>
        <Suspense fallback={<SkeletonRows rows={8} />}>{children}</Suspense>
      </AppShell>
    </SessionProvider>
  );
}
