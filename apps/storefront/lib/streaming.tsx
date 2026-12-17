import "server-only";
import { Suspense, type ReactNode } from "react";

export { settleWithin, streamBudgetMs } from "./settle";

async function Await<T>({
  request,
  children,
}: {
  request: Promise<T>;
  children: (value: T) => ReactNode;
}) {
  return children(await request);
}

/**
 * Renders a settled result at once, otherwise streams it behind `fallback`. Both sit in the same boundary, so an
 * in-place refresh (after an add or option change) keeps the visible content instead of remounting it or
 * showing the placeholder again. A failed request reaches the error boundary.
 */
export function Streamed<T>({
  settled,
  request,
  fallback,
  children,
}: {
  settled: { value: T } | undefined;
  request: Promise<T>;
  fallback: ReactNode;
  children: (value: T) => ReactNode;
}) {
  return (
    <Suspense fallback={fallback}>
      {settled ? (
        children(settled.value)
      ) : (
        <Await request={request}>{children}</Await>
      )}
    </Suspense>
  );
}
