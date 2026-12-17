import { Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import Link from "next/link";
import { Suspense } from "react";
import { describeOptions } from "@hair/shared";
import {
  api,
  capability,
  isGone,
  segment,
  signInStamp,
  type Cart,
  type Category,
  type CheckoutBinding,
} from "@/lib/api";
import { needsAttention, stockIssues, stockMessage } from "@/lib/bag-review";
import { bagQuantityLimit, cartUnits, units } from "@/lib/bag-quantity";
import { changeBagOption, updateBag } from "@/lib/cart-actions";
import { labelledOptions } from "@/lib/option-label";
import { Streamed, settleWithin, streamBudgetMs } from "@/lib/streaming";
import { BagSteps } from "@/components/bag-steps";
import { BagUnits } from "@/components/bag-count";
import { CartOption } from "@/components/cart-option";
import {
  CartEdits,
  CartLink,
  SaveStatus,
  SavingNote,
} from "@/components/cart-edits";
import { Plate } from "@/components/product-plate";
import { RetailMoney } from "@/components/retail-money";
import { CartSkeleton } from "@/components/skeletons";
import { SubmittedBag } from "@/components/submitted-bag";

export const metadata = { title: "Cart" };

// Real collections only: a link is offered when the live category index has it.
const collections = [
  { slug: "wigs", label: "Shop wigs" },
  { slug: "bundles", label: "Shop bundles" },
];

async function CollectionLinks() {
  const categories = await api<{ items: Category[] }>("store/categories")
    .then((c) => new Set(c.items.map((i) => i.slug)))
    .catch(() => new Set<string>());
  return collections
    .filter((c) => categories.has(c.slug))
    .map((c) => (
      <Link
        key={c.slug}
        className="button secondary"
        href={`/shop?category=${c.slug}`}
      >
        {c.label}
      </Link>
    ));
}

function EmptyCart() {
  return (
    <section className="cart-empty" aria-labelledby="cart-empty-title">
      <h2 id="cart-empty-title">Your cart is empty</h2>
      <p>
        Choose a piece and its exact option, then add it to your cart. Prices
        and stock are shown on every product.
      </p>
      <div className="actions">
        <Link className="button" href="/shop">
          Explore the catalogue
        </Link>
        <Suspense fallback={null}>
          <CollectionLinks />
        </Suspense>
      </div>
      <p className="muted">
        Not sure what to choose? Read the{" "}
        <Link href="/guide">shopping guide</Link> or{" "}
        <Link href="/services">ask about a service</Link>.
      </p>
    </section>
  );
}

export default async function CartPage() {
  const c = await capability("bag");
  const binding = {
    original: c?.id ?? "",
    signIn: signInStamp(await capability("buyer")),
  };
  // A saved cart this catalogue doesn't have reads as empty; adding an item starts a new one.
  const request = c
    ? api<Cart>(`carts/${segment(c.id)}`, "GET", undefined, {
        "X-Cart-Token": c.token,
      }).catch((e: unknown) => {
        if (isGone(e)) return null;
        throw e;
      })
    : Promise.resolve(null);
  const settled = await settleWithin(streamBudgetMs, { cart: request });
  return (
    <>
      <BagSteps />
      <Streamed
        settled={settled.cart}
        request={request}
        fallback={<CartSkeleton />}
      >
        {(cart) => <CartBody cart={cart} binding={binding} />}
      </Streamed>
    </>
  );
}

function CartBody({
  cart,
  binding,
}: {
  cart: Cart | null;
  binding: CheckoutBinding;
}) {
  if (cart && cart.submitted)
    return (
      <>
        <BagUnits units={0} />
        <Heading title="Your cart">
          This cart was already sent to checkout.
        </Heading>
        <SubmittedBag bag={cart} binding={binding} />
      </>
    );
  if (!cart || (!cart.items.length && !cart.unavailableItems?.length))
    return (
      <>
        <BagUnits units={0} />
        <Heading title="Your cart" />
        <EmptyCart />
      </>
    );
  const short = new Map(stockIssues(cart).map((s) => [s.variantId, s]));
  const choices = new Map(
    cart.choices?.map((c) => [c.variantId, labelledOptions(c.options)]),
  );
  const attention = needsAttention(cart);
  const pieces = cart.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <>
      <BagUnits units={cartUnits(cart)} />
      <Heading title="Your cart">
        Check each option and quantity. Stock and prices are confirmed again
        when you place the order.
      </Heading>
      <CartEdits>
        <div className="cart-layout">
          <div className="cart-items">
            {attention && (
              <p className="notice error" id="bag-attention">
                Some items need a decision before checkout. Your cart is saved;
                nothing changes until you choose.
              </p>
            )}
            <ul className="cart-lines">
              {cart.items.map((i) => {
                const issue = short.get(i.variantId),
                  note = `bag-line-${i.variantId}`,
                  quantityId = `quantity-${i.variantId}`,
                  lineChoices = choices.get(i.variantId),
                  options =
                    i.selection && describeOptions(i.selection.attributes);
                return (
                  <li key={i.variantId}>
                    <article
                      className={
                        issue ? "cart-line needs-attention" : "cart-line"
                      }
                    >
                      {i.selection && (
                        <Plate
                          name={i.selection.name}
                          texture={i.selection.attributes.Texture}
                          media={i.selection.thumbnail ?? undefined}
                        />
                      )}
                      <div className="cart-line-body">
                        <h2>
                          {i.selection?.name ?? "Item details not recorded"}
                        </h2>
                        {options && (
                          <p className="cart-line-options">{options}</p>
                        )}
                        <p className="cart-line-meta">
                          <span>SKU: {i.sku}</span> ·{" "}
                          <RetailMoney
                            amount={i.unitPrice}
                            currency={cart.currency}
                          />{" "}
                          each
                        </p>
                        {issue && (
                          <p id={note} className="field-error">
                            {stockMessage(issue)}
                          </p>
                        )}
                        <div className="cart-line-controls">
                          {lineChoices && (
                            <ActionForm
                              key={`${i.variantId}:${i.quantity}`}
                              action={changeBagOption.bind(
                                null,
                                binding,
                                i.variantId,
                                i.quantity,
                              )}
                              className="option-form"
                            >
                              <CartOption
                                sku={i.sku}
                                current={i.variantId}
                                options={lineChoices}
                              />
                              <SaveStatus />
                              <Submit secondary>
                                Change option
                                <span className="sr-only"> for {i.sku}</span>
                              </Submit>
                            </ActionForm>
                          )}
                          <ActionForm
                            key={i.quantity}
                            action={updateBag.bind(null, binding, i.variantId)}
                            className="quantity-form"
                          >
                            <div className="field">
                              <label htmlFor={quantityId}>
                                Quantity
                                <span className="sr-only"> for {i.sku}</span>
                              </label>
                              <input
                                id={quantityId}
                                name="quantity"
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={bagQuantityLimit}
                                defaultValue={i.quantity}
                                required
                                aria-invalid={issue ? true : undefined}
                                aria-describedby={issue ? note : undefined}
                              />
                            </div>
                            <SaveStatus />
                            <Submit secondary>Update quantity</Submit>
                          </ActionForm>
                          {issue && issue.available > 0 && (
                            <ActionForm
                              action={updateBag.bind(
                                null,
                                binding,
                                i.variantId,
                              )}
                              className="quantity-fix"
                            >
                              <input
                                type="hidden"
                                name="quantity"
                                value={issue.available}
                              />
                              <SaveStatus />
                              <Submit>
                                Change to {issue.available}
                                <span className="sr-only"> for {i.sku}</span>
                              </Submit>
                            </ActionForm>
                          )}
                          <ActionForm
                            action={updateBag.bind(null, binding, i.variantId)}
                            className="remove-form"
                          >
                            <input type="hidden" name="quantity" value="0" />
                            <SaveStatus />
                            <Submit secondary>
                              Remove<span className="sr-only"> {i.sku}</span>
                            </Submit>
                          </ActionForm>
                        </div>
                      </div>
                      <p className="cart-line-total">
                        Line total:{" "}
                        <RetailMoney
                          amount={i.lineTotal}
                          currency={cart.currency}
                        />
                      </p>
                    </article>
                  </li>
                );
              })}
              {cart.unavailableItems?.map((i) => (
                <li key={i.variantId}>
                  <article className="cart-line needs-attention">
                    <div className="cart-line-body">
                      <h2>Unavailable item</h2>
                      <p>
                        {i.quantity} in cart · This option is no longer sold.
                        Remove it before checking out.
                      </p>
                      <ActionForm
                        action={updateBag.bind(null, binding, i.variantId)}
                        className="remove-form"
                      >
                        <input type="hidden" name="quantity" value="0" />
                        <SaveStatus />
                        <Submit secondary>Remove unavailable item</Submit>
                      </ActionForm>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          </div>
          <aside
            className="order-summary cart-summary"
            aria-labelledby="cart-summary-title"
          >
            <h2 id="cart-summary-title">Order summary</h2>
            <p className="summary-count">
              {units(pieces)} {pieces === 1 ? "piece" : "pieces"} ·{" "}
              {cart.items.length}{" "}
              {cart.items.length === 1 ? "option" : "options"}
            </p>
            <dl className="summary">
              <div className="summary-total">
                <dt>Subtotal</dt>
                <dd>
                  <RetailMoney
                    amount={cart.subtotal}
                    currency={cart.currency}
                  />
                </dd>
              </div>
            </dl>
            <p className="summary-note">
              Pickup or delivery is chosen at checkout, which shows any fee and
              the full total before you place the test order.
            </p>
            {attention ? (
              <p>
                <a href="#bag-attention">Resolve the highlighted items</a> to
                continue to checkout.
              </p>
            ) : (
              <CartLink className="button" href="/checkout">
                Continue to checkout
              </CartLink>
            )}
            <CartLink className="summary-link" href="/shop">
              Continue shopping
            </CartLink>
            <SavingNote />
            {!attention && (
              <p className="summary-trade">
                Approved trade buyer?{" "}
                <CartLink href="/checkout/trade">
                  Review approved trade pricing
                </CartLink>
              </p>
            )}
          </aside>
        </div>
      </CartEdits>
    </>
  );
}
