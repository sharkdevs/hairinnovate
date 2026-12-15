import { Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import type { Cart, ReviewedCart } from "@/lib/api";
import type { CheckoutState } from "@/lib/bag-review";
import { checkOrder, openCheck, startNewBag } from "@/lib/cart-actions";
import { CheckEntry } from "./check-entry";
import { CheckoutForm } from "./checkout-form";
import { SelectionLine } from "./selection-line";

const Lines = ({ bag }: { bag: Cart }) =>
  bag.items.map((i) => (
    <SelectionLine key={i.variantId} line={i}>
      {i.quantity} in this bag
    </SelectionLine>
  ));

// Capture only the original bag ID in Next's encrypted server action closure.
// Authorization always comes from the current request, never the rendered page.
function checkActionFor(id: string) {
  return async function check(
    trade: boolean,
    state: CheckoutState,
    form: FormData,
  ) {
    "use server";
    return checkOrder(id, trade, state, form);
  };
}

export function Recovery({
  bag: { id },
  trade,
}: {
  bag: Cart;
  trade?: boolean;
}) {
  async function openAction(_: unknown, form: FormData) {
    "use server";
    return openCheck(id, trade ?? form.get("trade") === "1");
  }
  return (
    <CheckEntry
      openAction={openAction}
      checkAction={checkActionFor(id)}
      trade={trade}
    />
  );
}

/** A bag that already has an order: read-only, with safe ways to check it or keep shopping. */
export function SubmittedBag({ bag }: { bag: Cart }) {
  const { id } = bag;
  async function newBagAction() {
    "use server";
    return startNewBag(id);
  }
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
          Use Track your order with the reference and private access code from
          your confirmation. If you didn’t receive them, a check with the same
          details can help you find the order without placing another one.
        </p>
        <Recovery bag={bag} />
        <Lines bag={bag} />
      </section>
      <aside className="panel stack">
        <h2>Keep shopping</h2>
        <p>
          Start a new bag for anything else. The order from this bag isn’t
          changed, and nothing new is ordered until you check out again.
        </p>
        <ActionForm action={newBagAction}>
          <Submit secondary>Start a new bag</Submit>
        </ActionForm>
      </aside>
    </div>
  );
}

/** Checkout for a submitted bag: only an exact retry, which returns the existing order and never places another. */
export function OrderCheck({
  bag,
  trade = false,
}: {
  bag: ReviewedCart;
  trade?: boolean;
}) {
  return (
    <>
      <Heading eyebrow="Already sent to checkout" title="Check your order">
        This bag already has an order. Only the original details can match it.
        Checking never places another order. If prices or options have changed,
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
          action={checkActionFor(bag.id).bind(null, trade)}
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
