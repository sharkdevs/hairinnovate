import { Field, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { randomUUID } from "node:crypto";
import { api, capability, problem, segment, type Order } from "@/lib/api";
import { closeOrder, openOrder, startPayment } from "@/lib/cart-actions";
import {
  canInitiate,
  paymentGuidance,
  paymentStep,
  type PaymentStep,
} from "@/lib/payment-step";
import { SelectionLine } from "@/components/selection-line";
import {
  HoldLabel,
  PaymentFlow,
  PaymentPrompt,
  TestPayment,
} from "@/components/test-payment";

// Pilot guidance only: staff record each step; nothing schedules a real courier or collection.
function nextStep(order: Order, payment: PaymentStep) {
  const delivery = order.fulfilmentMethod === "DELIVERY";
  switch (order.status) {
    case "PENDING_PAYMENT":
      return paymentGuidance[payment].next;
    case "CONFIRMED":
      return "Payment is confirmed. The team will start preparing your order.";
    case "PROCESSING":
      return delivery
        ? "The team is preparing your order for dispatch."
        : "The team is preparing your order for pickup.";
    case "READY_FOR_PICKUP":
      return "Your order is ready to collect at the pilot showroom.";
    case "READY_FOR_DISPATCH":
      return "Your order is packed and waiting for the delivery hand-off.";
    case "SHIPPED":
      return "Your order is on its way. The team records completion after delivery.";
    default:
      return "";
  }
}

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
  const step = order ? paymentStep(order) : "settled";
  const next = order ? nextStep(order, step) : "";
  const held = step !== "ended" && step !== "unresolved";
  const { note } = paymentGuidance[step];
  const pay =
    canInitiate(step) && order?.expiresAt
      ? startPayment.bind(null, order.orderNumber, randomUUID())
      : undefined;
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
        <PaymentFlow action={pay} holdEnds={order.expiresAt ?? undefined}>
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
              </dl>
              {order.status === "PENDING_PAYMENT" && order.expiresAt && (
                <p>
                  <HoldLabel ended={!held} />{" "}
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
              <section aria-labelledby="order-breakdown" className="stack">
                <h3 id="order-breakdown">Order breakdown</h3>
                <dl className="summary">
                  {Object.entries({
                    "Items subtotal": order.subtotal,
                    [order.fulfilmentMethod === "DELIVERY"
                      ? "Delivery fee"
                      : "Pickup fee"]: order.deliveryFee,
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
              </section>
              {note && (
                <PaymentPrompt>
                  <p
                    className={
                      step === "start"
                        ? undefined
                        : step === "waiting"
                          ? "notice"
                          : "notice error"
                    }
                  >
                    {note}
                  </p>
                </PaymentPrompt>
              )}
              {pay && <TestPayment />}
              <a href="/track" className="quiet-link">
                Refresh status
              </a>
            </section>
            <aside className="panel stack">
              <section aria-label="Order progress" className="stack">
                <h2>Order progress</h2>
                <ol className="stack timeline">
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
                {next && (
                  <PaymentPrompt>
                    <p className="muted">Next: {next}</p>
                  </PaymentPrompt>
                )}
              </section>
              <h2>Save your access code</h2>
              <p>
                Keep this code and order reference together. Anyone with both
                can open the order.
              </p>
              <details>
                <summary>Show private access code</summary>
                <p className="token">{c.token}</p>
              </details>
              <ActionForm action={closeOrder.bind(null, order.orderNumber)}>
                <Submit secondary>Close order on this device</Submit>
              </ActionForm>
            </aside>
          </div>
        </PaymentFlow>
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
