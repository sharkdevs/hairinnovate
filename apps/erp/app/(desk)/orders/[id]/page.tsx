import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Field, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, seg } from "@/lib/api";
import { changeOrder } from "@/lib/sale-actions";
import { openedBy, SIGN_IN_FIELD } from "@/lib/sign-in-guard";
import type { Detail } from "@/lib/orders";
function Confirm({ text }: { text: string }) {
  return (
    <label className="check">
      <input type="checkbox" name="confirm" required />
      {text}
    </label>
  );
}
export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const u = await requirePerm("orders.read"),
    { id } = await params,
    o = await call<Detail>(`admin/orders/${seg(id)}`);
  const next = (
    {
      PENDING_PAYMENT: "CANCELLED",
      CONFIRMED: "PROCESSING",
      PROCESSING:
        o.fulfilment?.method === "PICKUP"
          ? "READY_FOR_PICKUP"
          : "READY_FOR_DISPATCH",
      READY_FOR_PICKUP: "COMPLETED",
      READY_FOR_DISPATCH: "SHIPPED",
      SHIPPED: "COMPLETED",
    } as Record<string, string>
  )[o.status];
  const action = (target: string, op: Parameters<typeof changeOrder>[2]) =>
    changeOrder.bind(null, id, target, op, randomUUID());
  return (
    <>
      <Heading eyebrow={`Sales / ${o.channel}`} title={o.orderNumber}>
        {localDate(o.createdAt)} (Nairobi) · {statusLabel(o.status)}
        {o.receipt && ` · Receipt ${o.receipt.receiptNumber}`}
      </Heading>
      <div className="split">
        <div className="stack">
          <section className="panel stack">
            <h2>Order summary</h2>
            {o.receipt && (
              <Link
                className="button secondary"
                href={`/receipts/${seg(id)}`}
                prefetch={false}
              >
                View receipt
              </Link>
            )}
            <dl className="summary">
              {Object.entries({
                "Items subtotal": o.subtotal,
                Discount: o.discount,
                [o.fulfilment?.method === "DELIVERY"
                  ? "Delivery fee"
                  : o.fulfilment?.method === "PICKUP"
                    ? "Pickup fee"
                    : "Fulfilment fee"]: o.deliveryFee,
                ...(o.tax === null ? {} : { Tax: o.tax }),
                Total: o.total,
                Paid: o.paid,
                Refunded: o.refunded,
                Balance: o.balance,
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>
                    <Money amount={v} currency={o.currency} />
                  </dd>
                </div>
              ))}
              <div>
                <dt>Payment status</dt>
                <dd>{statusLabel(o.paymentStatus)}</dd>
              </div>
            </dl>
            {o.status === "PENDING_PAYMENT" && o.expiresAt && (
              <p>
                Stock hold ends{" "}
                <time dateTime={o.expiresAt}>{localDate(o.expiresAt)}</time>{" "}
                (Nairobi)
              </p>
            )}
            {o.items.map((i) => (
              <p key={i.id}>
                <strong>
                  {i.selection?.name ?? "Item details not recorded"}
                </strong>
                {i.selection &&
                  Object.entries(i.selection.attributes)
                    .map(([k, v]) => ` · ${k}: ${v}`)
                    .join("")}
                <br />
                SKU: {i.sku} · {i.quantity} ×{" "}
                <Money amount={i.unitPrice} currency={o.currency} /> ·{" "}
                <Money amount={i.lineTotal} currency={o.currency} />
              </p>
            ))}
            {o.contactName && (
              <p>
                {o.contactName} · {o.contactPhone}
              </p>
            )}
            {o.fulfilment && (
              <p>
                {statusLabel(o.fulfilment.method)}
                {o.fulfilment.address ? ` · ${o.fulfilment.address}` : ""}
              </p>
            )}
            {o.attribution && (
              <dl className="summary">
                {Object.entries(o.attribution)
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>
                        {k === "landingPage"
                          ? "Landing page"
                          : k === "referralDomain"
                            ? "Referral domain"
                            : statusLabel(k)}
                      </dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
              </dl>
            )}
          </section>
          <section className="panel stack">
            <h2>Payments</h2>
            {!o.payments.length && <p>No payments recorded.</p>}
            {o.payments.map((p) => (
              <article className="stack" key={p.id}>
                <h3>
                  {p.method} · {statusLabel(p.status)}
                </h3>
                <p>
                  Captured <Money amount={p.captured} currency={o.currency} /> ·
                  Refunded <Money amount={p.refunded} currency={o.currency} />
                </p>
                {has(u, "orders.manage") &&
                  Number(p.captured) > Number(p.refunded) && (
                    <details>
                      <summary>Request a test refund</summary>
                      <ActionForm action={action(p.id, "refund")}>
                        <Field label="Refund amount">
                          <input
                            type="number"
                            name="amount"
                            min=".01"
                            step=".01"
                            required
                          />
                        </Field>
                        <Field label="Reason for refund">
                          <input name="reason" required maxLength={240} />
                        </Field>
                        <Field label="Return item (optional)">
                          <select name="orderItemId">
                            <option value="">No stock returned</option>
                            {o.items.map((i) => (
                              <option value={i.id} key={i.id}>
                                {i.selection ? `${i.selection.name} · ` : ""}
                                {i.sku}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Returned quantity">
                          <input
                            type="number"
                            name="quantity"
                            min={1}
                            defaultValue={1}
                          />
                        </Field>
                        <Field label="Condition of returned item">
                          <input name="condition" maxLength={240} />
                        </Field>
                        <Field label="Stock disposition">
                          <select name="disposition">
                            <option value="QUARANTINE">Quarantine</option>
                            <option value="RESTOCK">Restock</option>
                            <option value="DISCARD">Discard</option>
                          </select>
                        </Field>
                        <Confirm text="I confirm this simulated refund request against the original tender." />
                        <Submit>Submit for approval</Submit>
                      </ActionForm>
                    </details>
                  )}
                {p.refunds.map((r) => (
                  <div className="callout" key={r.id}>
                    <p>
                      Refund request ·{" "}
                      <Money amount={r.amount} currency={o.currency} /> ·{" "}
                      {statusLabel(r.status)}
                    </p>
                    <p>{r.reason}</p>
                    {r.returns.length ? (
                      <ul aria-label="Return disposition">
                        {r.returns.map((line) => (
                          <li key={line.id}>
                            {line.quantity} ×{" "}
                            {
                              o.items.find((i) => i.id === line.orderItemId)
                                ?.sku
                            }
                            {" · "}
                            {statusLabel(line.disposition)} · {line.condition}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No stock return requested.</p>
                    )}
                    {r.status === "REQUESTED" &&
                      has(u, "payments.refund") &&
                      r.requestedBy !== u.id && (
                        <ActionForm action={action(r.id, "decision")}>
                          <Field label="Refund decision">
                            <select name="decision" required defaultValue="">
                              <option disabled value="">
                                Choose…
                              </option>
                              <option value="APPROVED">
                                Approve test refund
                              </option>
                              <option value="REJECTED">Reject request</option>
                            </select>
                          </Field>
                          <Field label="Decision reason">
                            <input name="reason" required maxLength={240} />
                          </Field>
                          <Confirm text="I have reviewed the original tender and proposed stock disposition." />
                          <Submit>Record decision</Submit>
                        </ActionForm>
                      )}
                  </div>
                ))}
              </article>
            ))}
          </section>
        </div>
        <aside className="stack">
          {o.channel === "POS" &&
            o.paymentStatus === "PARTIALLY_PAID" &&
            has(u, "sales.create") && (
              <section className="panel stack">
                <h2>Balance payment</h2>
                {/* A recorded payment changes this key and remounts the form, so a recovered retry
                    cannot keep its old error or ticked confirmation beside the new balance. */}
                <ActionForm
                  key={`${o.payments.length}:${o.paid}`}
                  action={action("", "tender")}
                >
                  <input
                    type="hidden"
                    name={SIGN_IN_FIELD}
                    value={openedBy(u)}
                  />
                  <Field label="Additional cash tender">
                    <input
                      name="amount"
                      type="number"
                      min=".01"
                      max={o.balance}
                      step=".01"
                      required
                    />
                  </Field>
                  <Confirm text="I confirm this test cash tender." />
                  <Submit>Record payment</Submit>
                </ActionForm>
              </section>
            )}
          {!o.receipt && has(u, "orders.manage") && next && (
            <section className="panel stack">
              <h2>Fulfilment</h2>
              <ActionForm action={action("", "status")}>
                <input type="hidden" name="status" value={next} />
                <p>Next action: {statusLabel(next)}</p>
                <Field
                  label={
                    next === "CANCELLED"
                      ? "Cancellation reason"
                      : "Action note (optional)"
                  }
                >
                  <input
                    name="reason"
                    required={next === "CANCELLED"}
                    maxLength={240}
                  />
                </Field>
                <Confirm text="I confirm the status change." />
                <Submit>Update order</Submit>
              </ActionForm>
            </section>
          )}
          <section className="panel stack">
            <h2>Order history</h2>
            {o.history.map((h) => (
              <div key={h.id}>
                <strong>{statusLabel(h.toStatus)}</strong>
                <p>{localDate(h.createdAt)} (Nairobi)</p>
                {h.reason && <p>{h.reason}</p>}
              </div>
            ))}
          </section>
        </aside>
      </div>
    </>
  );
}
