import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import Link from "next/link";
import { api, capability, segment, type Cart } from "@/lib/api";
import { needsAttention, stockIssues, stockMessage } from "@/lib/bag-review";
import { bagQuantityLimit } from "@/lib/bag-quantity";
import { updateBag } from "@/lib/cart-actions";
import { BagSteps } from "@/components/bag-steps";
import { RetailMoney } from "@/components/retail-money";
import { SelectionLine } from "@/components/selection-line";
import { SubmittedBag } from "@/components/submitted-bag";

export default async function Bag() {
  const c = await capability("bag");
  const bag =
    c &&
    (await api<Cart>(`carts/${segment(c.id)}`, "GET", undefined, {
      "X-Cart-Token": c.token,
    }));
  const short = new Map(
    bag ? stockIssues(bag).map((s) => [s.variantId, s]) : [],
  );
  const attention = !!bag && needsAttention(bag);
  if (bag && bag.submitted)
    return (
      <>
        <BagSteps />
        <Heading eyebrow="Your selection" title="Shopping bag">
          This bag was already sent to checkout.
        </Heading>
        <SubmittedBag bag={bag} />
      </>
    );
  return (
    <>
      <BagSteps />
      <Heading eyebrow="Your selection" title="Shopping bag">
        Review your options and quantities before checkout.
      </Heading>
      {!bag || (!bag.items.length && !bag.unavailableItems?.length) ? (
        <Empty title="Your bag is empty">
          <Link href="/shop">Explore the catalogue</Link> to find your first
          item.
        </Empty>
      ) : (
        <div className="split order-layout">
          <div className="collection">
            {attention && (
              <p className="notice error" id="bag-attention">
                Some items need a decision before checkout. Your bag is saved;
                nothing changes until you choose.
              </p>
            )}
            {bag.items.map((i) => {
              const issue = short.get(i.variantId),
                note = `bag-line-${i.variantId}`;
              return (
                <article
                  className={
                    issue ? "panel stack needs-attention" : "panel stack"
                  }
                  key={i.variantId}
                >
                  <SelectionLine line={i} heading="h2">
                    <RetailMoney amount={i.unitPrice} currency={bag.currency} />{" "}
                    each · Line total:{" "}
                    <RetailMoney amount={i.lineTotal} currency={bag.currency} />
                  </SelectionLine>
                  {issue && (
                    <p id={note} className="field-error">
                      {stockMessage(issue)}
                    </p>
                  )}
                  <ActionForm
                    key={i.quantity}
                    action={updateBag.bind(null, bag.id, i.variantId)}
                    className="row"
                  >
                    <Field label={`Quantity for ${i.sku}`}>
                      <input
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
                    </Field>
                    <Submit secondary>Update quantity</Submit>
                  </ActionForm>
                  {issue && (
                    <ActionForm
                      action={updateBag.bind(null, bag.id, i.variantId)}
                      className="row"
                    >
                      <input
                        type="hidden"
                        name="quantity"
                        value={Math.max(0, issue.available)}
                      />
                      <Submit>
                        {issue.available > 0 ? (
                          <>
                            Change to {issue.available}
                            <span className="sr-only"> for {i.sku}</span>
                          </>
                        ) : (
                          <>
                            Remove<span className="sr-only"> {i.sku}</span>
                          </>
                        )}
                      </Submit>
                    </ActionForm>
                  )}
                  <p className="muted">Set quantity to 0 to remove.</p>
                </article>
              );
            })}
            {bag.unavailableItems?.map((i) => (
              <article
                key={i.variantId}
                className="panel stack needs-attention"
              >
                <h2>Unavailable item</h2>
                <p>{i.quantity} in bag · Remove before checking out.</p>
                <ActionForm action={updateBag.bind(null, bag.id, i.variantId)}>
                  <input type="hidden" name="quantity" value="0" />
                  <Submit secondary>Remove unavailable item</Submit>
                </ActionForm>
              </article>
            ))}
          </div>
          <aside className="panel stack order-summary">
            <p className="eyebrow">Your bag</p>
            <h2>Summary</h2>
            <dl className="summary">
              <div>
                <dt>Retail subtotal</dt>
                <dd>
                  <RetailMoney amount={bag.subtotal} currency={bag.currency} />
                </dd>
              </div>
            </dl>
            {attention ? (
              <p>
                <a href="#bag-attention">Resolve the highlighted items</a> to
                continue to checkout.
              </p>
            ) : (
              <>
                <Link className="button" href="/checkout">
                  Continue to checkout
                </Link>
                <Link href="/checkout/trade">
                  Review approved trade pricing
                </Link>
              </>
            )}
            <Link href="/shop">Continue browsing</Link>
          </aside>
        </div>
      )}
    </>
  );
}
