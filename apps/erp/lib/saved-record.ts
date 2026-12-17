import { call, StaffError } from "./api";
import type { Paged } from "./queue";

// Reads only the record a save returned to. An id the API refuses, or a record now out of reach, is an
// unavailable record for the page to explain, not a failure of the whole workspace.
export async function savedRecord<T>(path: string, id: string) {
  let items: T[] = [];
  try {
    items = (
      await call<Paged<T>>(`${path}?${new URLSearchParams({ id, limit: "1" })}`)
    ).items.slice(0, 1);
  } catch (e) {
    if (!(e instanceof StaffError && (e.status === 400 || e.status === 404)))
      throw e;
  }
  const page: Paged<T> = {
    items,
    total: items.length,
    offset: 0,
    limit: 1,
    hasMore: false,
  };
  return page;
}
