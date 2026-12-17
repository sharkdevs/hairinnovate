/**
 * Starts every request at once and waits a short budget for them. Results that arrive within it render in the
 * same response, so a fast page replaces the previous one whole, with no placeholder at all; anything slower
 * streams in later behind its own reserved-space placeholder.
 */
export async function settleWithin<T extends Record<string, Promise<unknown>>>(
  budgetMs: number,
  requests: T,
) {
  const done: { [K in keyof T]?: { value: Awaited<T[K]> } } = {};
  const all = Object.entries(requests).map(([key, request]) =>
    request.then(
      (value) => {
        done[key as keyof T] = { value: value as Awaited<T[keyof T]> };
      },
      () => undefined,
    ),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(all),
    new Promise((resolve) => (timer = setTimeout(resolve, budgetMs))),
  ]);
  clearTimeout(timer);
  return done;
}
/** Shoppers notice a wait from about a fifth of a second; a slower request streams instead of holding the page. */
export const streamBudgetMs = 180;
