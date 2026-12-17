import { Heading } from "@hair/ui";
import { redirect } from "next/navigation";
import { ActionForm, Submit } from "@hair/ui/forms";
import { type CheckoutBinding, type Cart, type ReviewedCart } from "@/lib/api";
import type { CheckoutState } from "@/lib/bag-review";
import {
  checkOrder,
  openCheck,
  startCheckout,
  startNewBag,
} from "@/lib/cart-actions";
import { CheckEntry } from "./check-entry";
import { CheckoutForm } from "./checkout-form";
import { SelectionLine } from "./selection-line";

const Lines = ({ bag }: { bag: Cart }) =>
  bag.items.map((i) => (
    <SelectionLine key={i.variantId} line={i}>
      {i.quantity} in this cart
    </SelectionLine>
  ));

// Bind the review, never the credentials. Authorization comes from the current request.
export function checkoutActionFor(binding: CheckoutBinding, trade: boolean) {
  return async function place(state: CheckoutState, form: FormData) {
    "use server";
    return startCheckout(binding, trade, state, form);
  };
}
function checkActionFor(binding: CheckoutBinding) {
  return async function check(
    trade: boolean,
    state: CheckoutState,
    form: FormData,
  ) {
    "use server";
    return checkOrder(binding, trade, state, form);
  };
}

export function Recovery({
  binding,
  account,
  trade,
}: {
  binding: CheckoutBinding;
  account?: { name: string; phone: string };
  trade?: boolean;
}) {
  async function openAction(_: unknown, form: FormData) {
    "use server";
    return openCheck(binding, trade ?? form.get("trade") === "1");
  }
  return (
    <CheckEntry
      openAction={openAction}
      checkAction={checkActionFor(binding)}
      account={account}
      trade={trade}
    />
  );
}

/** A bag that already has an order: read-only, with safe ways to check it or keep shopping. */
export function SubmittedBag({
  bag,
  binding,
}: {
  bag: Cart;
  binding: CheckoutBinding;
}) {
  async function newBagAction() {
    "use server";
    return startNewBag(binding);
  }
  async function signedInCheck() {
    "use server";
    const result = await openCheck(binding, false);
    if ("error" in result) return result;
    redirect("/checkout");
  }
  return (
    <div className="split order-layout">
      <section
        className="panel stack needs-attention"
        aria-labelledby="submitted-bag"
      >
        <p className="eyebrow">Already sent to checkout</p>
        <h2 id="submitted-bag">This cart can’t be ordered again</h2>
        <p>
          An order was already created from this cart, so its items and
          quantities can’t change and nothing can be added to it.
        </p>
        <p>
          Use Track your order with the reference and private access code from
          your confirmation. If you didn’t receive them, a check with the same
          details can help you find the order without placing another one.
        </p>
        {binding.signIn && (
          <ActionForm action={signedInCheck}>
            <Submit>Check a signed-in order</Submit>
          </ActionForm>
        )}
        <Recovery binding={binding} />
        <Lines bag={bag} />
      </section>
      <aside className="panel stack">
        <h2>Keep shopping</h2>
        <p>
          Start a new cart for anything else. The order from this cart isn’t
          changed, and nothing new is ordered until you check out again.
        </p>
        <ActionForm action={newBagAction}>
          <Submit secondary>Start a new cart</Submit>
        </ActionForm>
      </aside>
    </div>
  );
}

/** Checkout for a submitted bag: only an exact retry, which returns the existing order and never places another. */
export function OrderCheck({
  bag,
  binding,
  account,
  trade = false,
}: {
  bag: ReviewedCart;
  binding: CheckoutBinding;
  account?: { name: string; phone: string };
  trade?: boolean;
}) {
  return (
    <>
      <Heading title="Check your order">
        This cart already has an order. Only the original details can match it.
        Checking never places another order. If prices or options have changed,
        use Track your order or contact the team.
      </Heading>
      <div className="checkout-layout">
        <section className="panel stack" aria-labelledby="checkout-review">
          <h2 id="checkout-review">Items in this cart</h2>
          <Lines bag={bag} />
          <a className="quiet-link" href="/cart">
            Back to cart
          </a>
        </section>
        <CheckoutForm
          action={checkActionFor(binding).bind(null, trade)}
          account={account}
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
