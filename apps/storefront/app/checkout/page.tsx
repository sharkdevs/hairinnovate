import { redirect } from "next/navigation";
import Link from "next/link";
import { Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { api, capability, segment, type Cart } from "@/lib/api";
import { startCheckout } from "@/lib/cart-actions";
import { FulfilmentFields } from "@/components/fulfilment-fields";
import { BagSteps } from "@/components/bag-steps";
import { RetailMoney } from "@/components/retail-money";
import { SelectionLine } from "@/components/selection-line";
import type { CheckoutReview } from "@hair/contracts";

export default async function Checkout() {
  const c = await capability("bag");
  if (!c) redirect("/cart");
  const bag = await api<Cart & { review: CheckoutReview }>(
    `carts/${segment(c.id)}`,
    "GET",
    undefined,
    {
      "X-Cart-Token": c.token,
    },
  );
  if (!bag.items.length || bag.unavailableItems?.length) redirect("/cart");
  return (
    <>
      <BagSteps checkout />
      <Heading eyebrow="Contact & fulfilment" title="Checkout">
        Check your contact and fulfilment details. This is a test checkout; no
        real payment is collected.
      </Heading>
      <div className="split order-layout">
        <ActionForm className="panel form" action={startCheckout}>
          <h2>Contact details</h2>
          <Field label="Full name">
            <input name="name" autoComplete="name" maxLength={120} required />
          </Field>
          <Field label="Phone number">
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              maxLength={32}
              required
            />
          </Field>
          <FulfilmentFields review={bag.review} currency={bag.currency} />
          <label className="check">
            <input type="checkbox" name="confirm" required />I confirm the items
            and contact details for this test order.
          </label>
          <Submit>Place test order</Submit>
          <Link className="quiet-link" href="/cart">
            Review updated bag
          </Link>
        </ActionForm>
        <aside className="panel stack order-summary">
          <p className="eyebrow">Review</p>
          <h2>Your selection</h2>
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
        </aside>
      </div>
    </>
  );
}
