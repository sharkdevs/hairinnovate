/**
 * The header's piece count. Nothing here blocks rendering or navigation: the count starts unknown, is read in the
 * background from /cart/summary (never cached), and is replaced at once by any cart action's own result.
 * Refreshes asked for in the same moment share one read, and a read that started before a newer count, or was
 * overtaken by a later read, is discarded, so a slow or failed response never shows an older count.
 */
let units: number | null = null;
let version = 0;
let latest = 0;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function publishBagUnits(next: number) {
  units = next;
  version += 1;
  notify();
}

async function read() {
  const request = ++latest,
    seen = version;
  try {
    const response = await fetch("/cart/summary", {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return;
    const body: unknown = await response.json();
    const next =
      body && typeof body === "object" && "units" in body ? body.units : null;
    if (
      request === latest &&
      seen === version &&
      typeof next === "number" &&
      Number.isSafeInteger(next) &&
      next >= 0
    )
      publishBagUnits(next);
  } catch {
    // Offline or interrupted: keep the last known count; the next page or focus reads it again.
  }
}

export function refreshBagUnits() {
  // Waits a turn so a page that also publishes its own count does so first; then one read confirms it.
  pending ??= new Promise<void>((resolve) => setTimeout(resolve, 0)).then(
    () => {
      pending = null;
      return read();
    },
  );
  return pending;
}

export const bagUnits = () => units;
export function subscribeBagUnits(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
