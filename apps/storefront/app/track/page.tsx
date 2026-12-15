import { Field, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { randomUUID } from "node:crypto";
import { api, capability, problem, segment, type Order } from "@/lib/api";
import { closeOrder, openOrder, startPayment } from "@/lib/cart-actions";
import { SelectionLine } from "@/components/selection-line";

export default async function Track() {
  const c = await capability("order");
  let order: Order | undefined,
    error = "";
  if (c)
    try {
      order = await api<Order>(`orders/${segment(c.id)}`, "GET", undefined, {
        "X-Order-Token": c.token,
      });
    } catch (e) {
      error = problem(e);
    }
  return (
    <>
      <Heading
        eyebrow="Shop / Orders"
        title={order ? "Order details" : "Track your order"}
      >
        {order
          ? "Your latest order and payment status."
          : "Use the reference and private access code from your order confirmation."}
      </Heading>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {order && c ? (
        <div className="split">
          <section className="panel stack">
            <p className="eyebrow">Order reference</p>
            <h2>{order.orderNumber}</h2>
            <dl className="summary">
              {Object.entries({
                Order: order.status,
                Payment: order.paymentStatus,
                Fulfilment: order.fulfilmentMethod,
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{statusLabel(v)}</dd>
                </div>
              ))}
              {Object.entries({
                Total: order.total,
                "Payment received": order.paid,
                Refunded: order.refunded,
                "Balance due": order.balance,
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>
                    <Money amount={v} currency={order.currency} />
                  </dd>
                </div>
              ))}
            </dl>
            {order.status === "PENDING_PAYMENT" && order.expiresAt && (
              <p>
                Stock hold ends{" "}
                <time dateTime={order.expiresAt}>
                  {localDate(order.expiresAt)} (Nairobi)
                </time>
                . Refresh to check the latest payment status.
              </p>
            )}
            {order.items?.map((i) => (
              <SelectionLine key={i.variantId} line={i}>
                {i.quantity} ×{" "}
                <Money amount={i.unitPrice} currency={order!.currency} /> ·{" "}
                <Money amount={i.lineTotal} currency={order!.currency} />
              </SelectionLine>
            ))}
            {order.status === "PENDING_PAYMENT" && (
              <ActionForm action={startPayment.bind(null, randomUUID())}>
                <Submit>Initiate test payment</Submit>
              </ActionForm>
            )}
            <a href="/track" className="quiet-link">
              Refresh status
            </a>
          </section>
          <aside className="panel stack">
            <section aria-label="Order progress" className="stack">
              <h2>Order progress</h2>
              <ol className="stack">
                {order.history.map((step, index) => (
                  <li key={`${step.createdAt}-${index}`}>
                    <strong>Order: {statusLabel(step.status)}</strong>
                    {" · "}
                    <time dateTime={step.createdAt}>
                      {localDate(step.createdAt)} (Nairobi)
                    </time>
                  </li>
                ))}
              </ol>
            </section>
            <h2>Save your access code</h2>
            <p>
              Keep this code and order reference together. Anyone with both can
              open the order.
            </p>
            <details>
              <summary>Show private access code</summary>
              <p className="token">{c.token}</p>
            </details>
            <form action={closeOrder}>
              <button className="button secondary">
                Close order on this device
              </button>
            </form>
          </aside>
        </div>
      ) : (
        <ActionForm action={openOrder} className="panel form max-w-xl">
          <Field label="Order reference">
            <input name="number" maxLength={120} required />
          </Field>
          <Field label="Private access code">
            <input
              type="password"
              name="code"
              autoComplete="off"
              maxLength={512}
              required
            />
          </Field>
          <Submit>Look up order</Submit>
        </ActionForm>
      )}
    </>
  );
}
