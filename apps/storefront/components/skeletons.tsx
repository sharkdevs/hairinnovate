import { Heading } from "@hair/ui";

/**
 * Reserved-space placeholders for sections still on their way. Each keeps roughly the final shape so nothing
 * jumps when the content lands; screen readers hear one short status instead of empty boxes.
 */
function Block({ className = "" }: { className?: string }) {
  return <span className={`skeleton-block ${className}`} aria-hidden="true" />;
}

export function GridSkeleton({
  count = 4,
  label = "Loading products…",
}: {
  count?: number;
  label?: string;
}) {
  return (
    <div data-skeleton="" aria-busy="true">
      <p className="sr-only">{label}</p>
      <div className="product-grid" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="product-card skeleton-card">
            <Block className="skeleton-plate" />
            <Block className="skeleton-line short" />
            <Block className="skeleton-line" />
            <Block className="skeleton-line short" />
            <Block className="skeleton-button" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A section below the fold: holds its usual height so the page doesn't move while it loads. */
export function SectionSkeleton({
  className = "",
  label,
}: {
  className?: string;
  label: string;
}) {
  return (
    <div
      className={`section-skeleton shell ${className}`}
      data-skeleton=""
      aria-busy="true"
    >
      <p className="sr-only">{label}</p>
      <Block className="skeleton-heading" />
      <Block className="skeleton-line" />
      <Block className="skeleton-panel" />
    </div>
  );
}

export function CartSkeleton() {
  return (
    <>
      <Heading title="Your cart" />
      <div className="cart-layout" data-skeleton="" aria-busy="true">
        <p className="sr-only">Loading your cart…</p>
        <div className="cart-items" aria-hidden="true">
          <ul className="cart-lines">
            {[0, 1].map((i) => (
              <li key={i}>
                <div className="cart-line">
                  <Block className="skeleton-plate" />
                  <div className="cart-line-body">
                    <Block className="skeleton-line" />
                    <Block className="skeleton-line short" />
                    <Block className="skeleton-button" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="order-summary cart-summary" aria-hidden="true">
          <Block className="skeleton-heading" />
          <Block className="skeleton-line" />
          <Block className="skeleton-button" />
        </div>
      </div>
    </>
  );
}

export function AccountSkeleton() {
  return (
    <>
      <Heading title="Your account" />
      <div className="split" data-skeleton="" aria-busy="true">
        <p className="sr-only">Loading your account…</p>
        <div className="stack" aria-hidden="true">
          <Block className="skeleton-heading" />
          <Block className="skeleton-panel" />
          <Block className="skeleton-panel" />
        </div>
        <div className="panel stack" aria-hidden="true">
          <Block className="skeleton-heading" />
          <Block className="skeleton-line" />
          <Block className="skeleton-button" />
        </div>
      </div>
    </>
  );
}

/** Holds the order history's place while the rest of the account is already usable. */
export function HistorySkeleton() {
  return (
    <section
      className="stack min-w-0"
      aria-labelledby="your-orders"
      data-skeleton=""
      aria-busy="true"
    >
      <h2 id="your-orders">Your orders</h2>
      <p className="sr-only">Loading your orders…</p>
      <div className="stack" aria-hidden="true">
        <Block className="skeleton-line" />
        <Block className="skeleton-panel" />
        <Block className="skeleton-panel" />
      </div>
    </section>
  );
}
export function ProductSkeleton() {
  return (
    <div className="split product-detail" data-skeleton="" aria-busy="true">
      <p className="sr-only">Loading this product…</p>
      <Block className="skeleton-plate" />
      <div className="stack" aria-hidden="true">
        <Block className="skeleton-line short" />
        <Block className="skeleton-heading" />
        <Block className="skeleton-line" />
        <Block className="skeleton-panel" />
        <Block className="skeleton-button" />
      </div>
    </div>
  );
}

export function FiltersSkeleton() {
  return (
    <div className="filters" aria-hidden="true">
      <Block className="skeleton-field" />
      <Block className="skeleton-field" />
      <Block className="skeleton-field" />
      <Block className="skeleton-button" />
    </div>
  );
}
