const dayMs = 86_400_000;
const nairobiOffsetMs = 3 * 60 * 60 * 1000;

export function reportRange(p: { from?: string; to?: string }) {
  const date = (v: string, end: boolean) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith("0000")) return NaN;
    // Date-only strings parse at UTC midnight, normalizing e.g. Feb 30 into March.
    const day = new Date(v);
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== v)
      return NaN;
    return day.getTime() - nairobiOffsetMs + (end ? dayMs : 0);
  };
  const from = p.from ? date(p.from, false) : undefined,
    to = p.to ? date(p.to, true) : undefined,
    q = new URLSearchParams();
  if (
    (from !== undefined && !Number.isFinite(from)) ||
    (to !== undefined && !Number.isFinite(to))
  )
    return null;
  const end = to ?? Date.now(),
    start = from ?? end - 30 * dayMs;
  if (start >= end || end - start > 366 * dayMs) return null;
  if (from !== undefined) q.set("from", new Date(from).toISOString());
  if (to !== undefined) q.set("to", new Date(to).toISOString());
  return q;
}
