export const PAGE_SIZE = 20;
export type Params = Record<string, string | string[] | undefined>;
export type QueueKeys = { q: string; status: string; offset: string };
export type QueueState = { q: string; status: string; offset: number };
export type Paged<T> = {
  items: T[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
};

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

// Unknown or malformed values fall back to safe defaults so a stale bookmark never produces an API error.
export function readQueue(
  params: Params,
  keys: QueueKeys,
  defaultStatus: string,
  allowed: readonly string[],
): QueueState {
  const requested = first(params[keys.status]);
  const offset = Number.parseInt(first(params[keys.offset]), 10);
  return {
    q: first(params[keys.q]).trim().slice(0, 80),
    status: allowed.includes(requested) ? requested : defaultStatus,
    offset: Number.isFinite(offset) ? Math.max(0, Math.min(100000, offset)) : 0,
  };
}

export function queueQuery(state: QueueState, focus = "") {
  const query = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(state.offset),
  });
  if (state.q) query.set("q", state.q);
  if (state.status !== "ALL") query.set("status", state.status);
  if (focus === "today" || focus === "overdue") query.set("due", focus);
  if (focus === "unassigned") query.set("assigned", "none");
  return query.toString();
}

export function readFocus(
  params: Params,
  key: string,
  allowed: readonly string[],
) {
  const requested = first(params[key]);
  return allowed.includes(requested) ? requested : "";
}

export function queueHref(
  path: string,
  params: Params,
  overrides: Record<string, string | undefined>,
) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...overrides })) {
    const text = first(value);
    if (text) query.set(key, text);
  }
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export function pageSummary(page: Paged<unknown>) {
  if (!page.items.length) return null;
  return `Showing ${page.offset + 1}–${page.offset + page.items.length} of ${page.total}`;
}
