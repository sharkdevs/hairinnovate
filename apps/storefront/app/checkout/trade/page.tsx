import Link from "next/link";
import { redirect } from "next/navigation";
import { Heading, Money } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import type { TradeLineIssue } from "@hair/contracts";
import {
  api,
  capability,
  segment,
  signInStamp,
  ShopError,
  type CheckoutBinding,
  type ReviewedCart,
} from "@/lib/api";
import { stockIssues, stockMessage } from "@/lib/bag-review";
import { bagQuantityLimit, minimumCorrection, units } from "@/lib/bag-quantity";
import { updateBag } from "@/lib/cart-actions";
import { CheckoutForm } from "@/components/checkout-form";
import { SelectionLine, SummaryLine } from "@/components/selection-line";
import {
  checkoutActionFor,
  OrderCheck,
  Recovery,
} from "@/components/submitted-bag";

function Correction({
  binding,
  variantId,
  sku,
  quantity,
  label,
}: {
  binding: CheckoutBinding;
  variantId: string;
  sku: string;
  quantity: number;
  label: string;
}) {
  return (
    <ActionForm
      action={updateBag.bind(null, binding, variantId)}
      className="row"
    >
      <input type="hidden" name="quantity" value={quantity} />
      <input type="hidden" name="returnTo" value="trade" />
      <Submit secondary>
        {label}
        <span className="sr-only">{quantity ? ` for ${sku}` : ` ${sku}`}</span>
      </Submit>
    </ActionForm>
  );
}

function IssueLine({
  binding,
  issue,
  available,
  currency,
}: {
  binding: CheckoutBinding;
  issue: TradeLineIssue;
  available: number;
  currency: string;
}) {
  if (issue.reason === "NO_TRADE_PRICE")
    return (
      <article className="stack needs-attention">
        <SelectionLine line={issue}>{issue.quantity} in cart</SelectionLine>
        <p className="field-error">
          {issue.sku} has no approved trade price on your account. Remove it to
          continue with a trade order, or use retail checkout.
        </p>
        <Correction {...issue} binding={binding} quantity={0} label="Remove" />
      </article>
    );
  const fix = minimumCorrection(issue.minimum, available);
  return (
    <article className="stack needs-attention">
      <SelectionLine line={issue}>
        {issue.quantity} in cart · Your trade price{" "}
        <Money amount={issue.unitPrice} currency={currency} /> each
      </SelectionLine>
      <p className="field-error">
        Your approved trade minimum for {issue.sku} is {units(issue.minimum)}{" "}
        units; your cart has {issue.quantity}.
        {fix === "short" &&
          ` Only ${available} can be ordered right now, so this line can’t meet the minimum. Remove it or use retail checkout.`}
        {fix === "over-limit" &&
          ` This online checkout can place up to ${units(bagQuantityLimit)} of one option, so it can’t meet this minimum. Remove the line to continue with the rest of your cart, or contact the team to arrange this quantity.`}
      </p>
      {fix === "change" ? (
        <Correction
          {...issue}
          binding={binding}
          quantity={issue.minimum}
          label={`Change to ${issue.minimum}`}
        />
      ) : (
        <div className="actions">
          <Correction
            {...issue}
            binding={binding}
            quantity={0}
            label="Remove"
          />
          {fix === "over-limit" && (
            <Link href="/contact">
              Contact the team
              <span className="sr-only"> about {issue.sku}</span>
            </Link>
          )}
        </div>
      )}
    </article>
  );
}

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
  const binding = { original: b.id, signIn: signInStamp(c) };
  if (bag?.submitted) return <OrderCheck bag={bag} binding={binding} trade />;
  if (bag?.unavailableItems?.length) redirect("/cart");
  const short = bag ? stockIssues(bag) : [];
  const units = new Map(bag?.stock?.map((s) => [s.variantId, s.available]));
  const issues = bag?.tradeIssues ?? [];
  const heading = (
    <Heading title="Trade checkout">
      Review account-specific prices and minimums before placing a test order.
    </Heading>
  );
  if (bag?.items.length && !issues.length && !short.length)
    return (
      <CheckoutForm
        action={checkoutActionFor(binding, true)}
        review={bag.review}
        currency={bag.currency}
        subtotal={bag.subtotal}
        trade
        heading={heading}
        recovery={<Recovery binding={binding} trade />}
        summaryTitle="Trade quote"
        lines={
          <ul className="summary-lines">
            {bag.items.map((i) => (
              <SummaryLine
                key={i.variantId}
                line={i}
                total={
                  <>
                    <Money amount={i.lineTotal} currency={bag.currency} />
                    <small>
                      <Money amount={i.unitPrice} currency={bag.currency} />{" "}
                      each
                    </small>
                  </>
                }
              />
            ))}
          </ul>
        }
      />
    );
  return (
    <>
      {heading}
      {bag && (bag.items.length || issues.length) ? (
        <div className="checkout-layout">
          <section className="panel stack">
            <h2>Trade quote not available</h2>
            <p>
              Lines that meet your approved terms keep their trade price; adjust
              the highlighted lines to continue.
            </p>
            {issues.map((issue) => (
              <IssueLine
                key={issue.variantId}
                binding={binding}
                issue={issue}
                available={units.get(issue.variantId) ?? 0}
                currency={bag.currency}
              />
            ))}
            {bag.items.map((i) => {
              const s = short.find((x) => x.variantId === i.variantId);
              return (
                <article
                  key={i.variantId}
                  className={s ? "stack needs-attention" : "stack"}
                >
                  <SelectionLine line={i}>
                    {i.quantity} ×{" "}
                    <Money amount={i.unitPrice} currency={bag.currency} /> ·{" "}
                    <Money amount={i.lineTotal} currency={bag.currency} />
                  </SelectionLine>
                  {s ? (
                    <p className="field-error">{stockMessage(s)}</p>
                  ) : (
                    <p className="muted">Meets your approved trade terms.</p>
                  )}
                </article>
              );
            })}
          </section>
          <aside className="panel stack">
            <h2>Next step</h2>
            <p>
              Correct the highlighted lines here, or change any quantity in your
              cart. Retail checkout stays available for the same cart.
            </p>
            <div className="actions">
              <Link href="/cart" className="button">
                Return to cart
              </Link>
              <Link href="/account">Customer account</Link>
            </div>
          </aside>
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
            <Link href="/cart">Return to cart</Link>
          </div>
        </div>
      )}
    </>
  );
}
