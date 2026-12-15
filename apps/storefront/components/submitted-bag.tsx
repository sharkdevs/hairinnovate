import Link from "next/link";
import { Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import type { Cart, ReviewedCart } from "@/lib/api";
import type { CheckoutState } from "@/lib/bag-review";
import { startNewBag } from "@/lib/cart-actions";
import { CheckoutForm } from "./checkout-form";
import { SelectionLine } from "./selection-line";

const Lines = ({ bag }: { bag: Cart }) =>
  bag.items.map((i) => (
    <SelectionLine key={i.variantId} line={i}>
      {i.quantity} in this bag
    </SelectionLine>
  ));

/** A bag that already has an order: read-only, with safe ways to check it or keep shopping. */
export function SubmittedBag({ bag }: { bag: Cart }) {
  return (
    <div className="split order-layout">
      <section
        className="panel stack needs-attention"
        aria-labelledby="submitted-bag"
      >
        <p className="eyebrow">Already sent to checkout</p>
        <h2 id="submitted-bag">This bag can’t be ordered again</h2>
        <p>
          An order was already created from this bag, so its items and
          quantities can’t change and nothing can be added to it.
        </p>
        <p>
          Open that order from Track your order with the reference and private
          access code from your confirmation. If you didn’t receive them, check
          with exactly the same details you used: you’ll see the existing order,
          and no second order is placed.
        </p>
        <div className="actions">
          <Link className="button" href="/checkout">
            Check with the same details
          </Link>
          <Link href="/checkout/trade">Check a trade order</Link>
          <Link href="/track">Track your order</Link>
          <Link href="/contact">Contact the team</Link>
        </div>
        <Lines bag={bag} />
      </section>
      <aside className="panel stack">
        <h2>Keep shopping</h2>
        <p>
          Start a new bag for anything else. The order from this bag isn’t
          changed, and nothing new is ordered until you check out again.
        </p>
        <ActionForm action={startNewBag}>
          <Submit secondary>Start a new bag</Submit>
        </ActionForm>
      </aside>
    </div>
  );
}

/** Checkout for a submitted bag: only an exact retry, which returns the existing order and never places another. */
export function OrderCheck({
  bag,
  action,
  trade = false,
}: {
  bag: ReviewedCart;
  action: (state: CheckoutState, form: FormData) => Promise<CheckoutState>;
  trade?: boolean;
}) {
  return (
    <>
      <Heading eyebrow="Already sent to checkout" title="Check your order">
        An order was already created from this bag. Enter exactly the same
        details you used to see it; checking never places another order. If this
        bag’s prices or options have changed since, it can’t be matched here:
        use Track your order or contact the team.
      </Heading>
      <div className="checkout-layout">
        <section className="panel stack" aria-labelledby="checkout-review">
          <h2 id="checkout-review">Items in this bag</h2>
          <Lines bag={bag} />
          <a className="quiet-link" href="/cart">
            Back to bag
          </a>
        </section>
        <CheckoutForm
          action={action}
          review={bag.review}
          currency={bag.currency}
          subtotal={bag.subtotal}
          trade={trade}
          check
        />
      </div>
    </>
  );
}
