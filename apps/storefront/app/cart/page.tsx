import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import Link from "next/link";
import { api, capability, segment, type Cart } from "@/lib/api";
import { updateBag } from "@/lib/cart-actions";
import { BagSteps } from "@/components/bag-steps";
import { RetailMoney } from "@/components/retail-money";
import { SelectionLine } from "@/components/selection-line";

export default async function Bag() {
  const c = await capability("bag");
  const bag =
    c &&
    (await api<Cart>(`carts/${segment(c.id)}`, "GET", undefined, {
      "X-Cart-Token": c.token,
    }));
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
            {bag.items.map((i) => (
              <article className="panel stack" key={i.variantId}>
                <SelectionLine line={i} heading="h2">
                  <RetailMoney amount={i.unitPrice} currency={bag.currency} />{" "}
                  each · Line total:{" "}
                  <RetailMoney amount={i.lineTotal} currency={bag.currency} />
                </SelectionLine>
                <ActionForm
                  action={updateBag.bind(null, i.variantId)}
                  className="row"
                >
                  <Field label={`Quantity for ${i.sku}`}>
                    <input
                      name="quantity"
                      type="number"
                      min={0}
                      max={999}
                      defaultValue={i.quantity}
                      required
                    />
                  </Field>
                  <Submit secondary>Update quantity</Submit>
                </ActionForm>
                <p className="muted">Set quantity to 0 to remove.</p>
              </article>
            ))}
            {bag.unavailableItems?.map((i) => (
              <article key={i.variantId} className="panel stack">
                <h2>Unavailable item</h2>
                <p>{i.quantity} in bag · Remove before checking out.</p>
                <ActionForm action={updateBag.bind(null, i.variantId)}>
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
            {!bag.unavailableItems?.length && (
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
