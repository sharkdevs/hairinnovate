import Link from "next/link";
import { redirect } from "next/navigation";
import { Heading, Money } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { api, capability, segment, ShopError, type Cart } from "@/lib/api";
import { tradeCheckout } from "@/lib/cart-actions";
import { FulfilmentFields } from "@/components/fulfilment-fields";
import { SelectionLine } from "@/components/selection-line";
import type { CheckoutReview } from "@hair/contracts";
type ReviewedCart = Cart & { review: CheckoutReview };
export default async function Trade() {
  const [b, c] = await Promise.all([capability("bag"), capability("buyer")]);
  if (!b) redirect("/cart");
  let bag: ReviewedCart | undefined;
  if (c)
    try {
      bag = await api<ReviewedCart>(
        `carts/${segment(b.id)}/trade`,
        "GET",
        undefined,
        {
          Authorization: `Bearer ${c.token}`,
          "X-Cart-Token": b.token,
        },
      );
    } catch (e) {
      if (!(e instanceof ShopError) || e.status >= 500) throw e;
    }
  if (bag?.unavailableItems?.length) redirect("/cart");
  return (
    <>
      <Heading eyebrow="Customer account / Wholesale" title="Trade checkout">
        Review account-specific prices and minimums before placing a test order.
      </Heading>
      {bag?.items.length ? (
        <div className="split">
          <section className="panel stack">
            <h2>Trade quote</h2>
            {bag.items.map((i) => (
              <SelectionLine key={i.variantId} line={i}>
                {i.quantity} ×{" "}
                <Money amount={i.unitPrice} currency={bag.currency} /> ·{" "}
                <Money amount={i.lineTotal} currency={bag.currency} />
              </SelectionLine>
            ))}
            <p>
              Subtotal: <Money amount={bag.subtotal} currency={bag.currency} />
            </p>
          </section>
          <ActionForm action={tradeCheckout} className="panel form">
            <FulfilmentFields review={bag.review} currency={bag.currency} />
            <label className="check">
              <input type="checkbox" name="confirm" required />I confirm the
              quoted quantities, prices and test trade order.
            </label>
            <Submit>Place test trade order</Submit>
            <Link className="quiet-link" href="/cart">
              Review updated bag
            </Link>
          </ActionForm>
        </div>
      ) : (
        <div className="panel stack">
          <h2>
            {c
              ? "Trade quote not available"
              : "Sign in to review trade pricing"}
          </h2>
          <p>
            {c
              ? "Check the items, minimum quantities and approved account status. No order has been placed."
              : "A customer account with approved terms is needed. You can also use regular retail checkout."}
          </p>
          <div className="actions">
            <Link href="/account" className="button">
              Customer account
            </Link>
            <Link href="/cart">Return to bag</Link>
          </div>
        </div>
      )}
    </>
  );
}
