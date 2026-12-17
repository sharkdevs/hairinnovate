import { randomUUID } from "node:crypto";
import Link from "next/link";
import type { BuyerOrders } from "@hair/contracts/account";
import { localDate, Money, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { RetailMoney } from "@/components/retail-money";
import { SummaryLine } from "@/components/selection-line";
import { orderAgain } from "@/lib/account-actions";

export function OrderHistory({
  orders,
  signIn,
  cartId,
}: {
  orders: BuyerOrders;
  signIn: string;
  cartId: string | null;
}) {
  const { offset, limit, hasMore } = orders;
  return (
    <section
      className="stack min-w-0"
      aria-labelledby="your-orders"
      id="orders"
    >
      <div className="stack">
        <h2 id="your-orders">Your orders</h2>
        <p>
          Only verified purchases made while signed in appear here. For guest
          orders, use your private tracking code.
        </p>
        {!!orders.items.length && (
          <p className="muted">
            Order again adds the same options at today’s retail prices. It keeps
            your other items and tops up quantities only if you have fewer.
            Review trade pricing separately from your cart. Nothing is ordered
            or paid for here.
          </p>
        )}
      </div>
      {orders.items.map((order) => {
        const { orderNumber } = order;
        const Amount = order.channel === "ONLINE" ? RetailMoney : Money;
        const key = randomUUID();
        async function repeat() {
          "use server";
          return orderAgain(signIn, cartId, orderNumber, key);
        }
        return (
          <article
            key={orderNumber}
            className="panel stack min-w-0"
            aria-label={orderNumber}
          >
            <div>
              <p className="eyebrow">
                {order.channel === "TRADE" ? "Trade" : "Retail"} ·{" "}
                <time dateTime={order.createdAt}>
                  {localDate(order.createdAt)}
                </time>
              </p>
              <strong className="token">{orderNumber}</strong>
            </div>
            <p>
              Order: {statusLabel(order.status)} · Payment:{" "}
              {statusLabel(order.paymentStatus)}
            </p>
            <ul className="summary-lines">
              {order.items.map((item) => (
                <SummaryLine
                  key={item.variantId}
                  line={item}
                  total={
                    <Amount amount={item.lineTotal} currency={order.currency} />
                  }
                />
              ))}
            </ul>
            <div className="row between">
              <strong>
                Order total:{" "}
                <Amount amount={order.total} currency={order.currency} />
              </strong>
              <ActionForm action={repeat}>
                <Submit secondary>
                  Order again
                  <span className="sr-only"> from {orderNumber}</span>
                </Submit>
              </ActionForm>
            </div>
          </article>
        );
      })}
      {!orders.items.length && (
        <p className="empty">
          {offset ? "No more orders on this page." : "No signed-in orders yet."}{" "}
          <Link href="/shop">Browse the shop</Link>
        </p>
      )}
      {(offset > 0 || hasMore) && (
        <nav className="row between" aria-label="Order history pages">
          {offset > 0 && (
            <Link
              href={`/account?offset=${Math.max(0, offset - limit)}#orders`}
            >
              Newer orders
            </Link>
          )}
          {hasMore && (
            <Link href={`/account?offset=${offset + limit}#orders`}>
              Older orders
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
