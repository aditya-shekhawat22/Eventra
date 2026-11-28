// Mirrors services/api/app/services/opportunity_logic.py so the UI can preview edits.
// The server recomputes on save and is the source of truth.
export const WEIGHTS = { demand: 0.35, inverse_competition: 0.25, growth: 0.25, feasibility: 0.15 } as const;
export type Component = keyof typeof WEIGHTS;
export const COMPONENTS: { key: Component; label: string; help: string }[] = [
  { key: "demand", label: "Demand", help: "Evidence of buyer and exhibitor demand in this market (0–100)" },
  { key: "inverse_competition", label: "Low competition", help: "100 = no comparable events; 0 = saturated calendar" },
  { key: "growth", label: "Growth", help: "Sector and market growth signals (0–100)" },
  { key: "feasibility", label: "Feasibility", help: "Venues, access, regulation and operating fit (0–100)" },
];

export type Inputs = Partial<Record<Component, number | null>>;

export function score(i: Inputs): number | null {
  let s = 0;
  for (const k of Object.keys(WEIGHTS) as Component[]) {
    const v = i[k];
    if (v === null || v === undefined || Number.isNaN(v)) return null; // missing input => no final score
    if (v < 0 || v > 100) return null;
    s += WEIGHTS[k] * v;
  }
  return Math.round(s * 10) / 10;
}

export function sensitivity(i: Inputs, delta = 10) {
  const base = score(i);
  if (base === null) return [];
  return COMPONENTS.map(({ key, label }) => {
    const v = i[key] as number;
    const lo = score({ ...i, [key]: Math.max(0, v - delta) })!;
    const hi = score({ ...i, [key]: Math.min(100, v + delta) })!;
    return { key, label, minus: Math.round((lo - base) * 10) / 10, plus: Math.round((hi - base) * 10) / 10 };
  });
}
