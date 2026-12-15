export function reportRange(p: { from?: string; to?: string }) {
  const date = (v: string, end: boolean) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return NaN;
    return Date.parse(`${v}T00:00:00+03:00`) + (end ? 86400000 : 0);
  };
  const from = p.from ? date(p.from, false) : undefined,
    to = p.to ? date(p.to, true) : undefined,
    q = new URLSearchParams();
  if (
    (from !== undefined && !Number.isFinite(from)) ||
    (to !== undefined && !Number.isFinite(to))
  )
    return null;
  const start = from ?? (to ?? Date.now()) - 30 * 86400000,
    end = to ?? Date.now();
  if (start >= end || end - start > 366 * 86400000) return null;
  if (from !== undefined) q.set("from", new Date(from).toISOString());
  if (to !== undefined) q.set("to", new Date(to).toISOString());
  return q;
}
