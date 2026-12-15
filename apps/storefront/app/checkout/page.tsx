import { redirect } from "next/navigation";
import { Heading } from "@hair/ui";
import { api, capability, segment, type ReviewedCart } from "@/lib/api";
import { needsAttention } from "@/lib/bag-review";
import { startCheckout } from "@/lib/cart-actions";
import { BagSteps } from "@/components/bag-steps";
import { CheckoutForm } from "@/components/checkout-form";
import { RetailMoney } from "@/components/retail-money";
import { SelectionLine } from "@/components/selection-line";
import { OrderCheck } from "@/components/submitted-bag";

export default async function Checkout() {
  const c = await capability("bag");
  if (!c) redirect("/cart");
  const bag = await api<ReviewedCart>(
    `carts/${segment(c.id)}`,
    "GET",
    undefined,
    {
      "X-Cart-Token": c.token,
    },
  );
  // An order already exists: only an exact retry, which returns it, is offered.
  if (bag.submitted) return <OrderCheck bag={bag} action={startCheckout} />;
  // The bag page explains each line that needs a decision; never adjust it here.
  if (!bag.items.length || needsAttention(bag)) redirect("/cart");
  return (
    <>
      <BagSteps checkout />
      <Heading eyebrow="Review & details" title="Checkout">
        Review your selection, then add contact and fulfilment details. This is
        a test checkout; no real payment is collected.
      </Heading>
      <div className="checkout-layout">
        <section
          className="panel stack order-summary"
          aria-labelledby="checkout-review"
        >
          <p className="eyebrow">Review</p>
          <h2 id="checkout-review">Your selection</h2>
          {bag.items.map((i) => (
            <SelectionLine key={i.variantId} line={i}>
              {i.quantity} ×{" "}
              <RetailMoney amount={i.unitPrice} currency={bag.currency} /> ·{" "}
              <RetailMoney amount={i.lineTotal} currency={bag.currency} />
            </SelectionLine>
          ))}
          <dl className="summary">
            <div>
              <dt>Items subtotal</dt>
              <dd>
                <RetailMoney amount={bag.subtotal} currency={bag.currency} />
              </dd>
            </div>
          </dl>
          <p className="muted">
            Availability and prices are checked again when you place the order.
          </p>
          <a className="quiet-link" href="/cart">
            Change items or quantities
          </a>
        </section>
        <CheckoutForm
          action={startCheckout}
          review={bag.review}
          currency={bag.currency}
          subtotal={bag.subtotal}
        />
      </div>
    </>
  );
}
