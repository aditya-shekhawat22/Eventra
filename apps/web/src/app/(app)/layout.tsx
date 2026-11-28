"use client";

import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { ComingSoonPage } from "@/components/coming-soon";
import { AppShell } from "@/components/shell";
import { SkeletonRows } from "@/components/ui";
import { featureForPath, useLiveFeatures } from "@/lib/features";
import { SessionProvider } from "@/lib/session";

function FeatureGate({ children }: { children: ReactNode }) {
  const path = usePathname();
  const live = useLiveFeatures();
  const f = featureForPath(path);
  if (f && !live.has(f.key)) return <ComingSoonPage label={f.label} />;
  return <>{children}</>;
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <AppShell>
        <Suspense fallback={<SkeletonRows rows={8} />}>
          <FeatureGate>{children}</FeatureGate>
        </Suspense>
      </AppShell>
    </SessionProvider>
  );
}
