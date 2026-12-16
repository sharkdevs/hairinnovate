import { redirect } from "next/navigation";
import { Heading } from "@hair/ui";
import { api, capability, isGone, segment, type ReviewedCart } from "@/lib/api";
import { needsAttention } from "@/lib/bag-review";
import { startCheckout } from "@/lib/cart-actions";
import { BagSteps } from "@/components/bag-steps";
import { CheckoutForm } from "@/components/checkout-form";
import { RetailMoney } from "@/components/retail-money";
import { SummaryLine } from "@/components/selection-line";
import { OrderCheck, Recovery } from "@/components/submitted-bag";

export default async function Checkout() {
  const c = await capability("bag");
  if (!c) redirect("/cart");
  const cart = await api<ReviewedCart>(
    `carts/${segment(c.id)}`,
    "GET",
    undefined,
    {
      "X-Cart-Token": c.token,
    },
  ).catch((e: unknown) => {
    if (isGone(e)) return null;
    throw e;
  });
  if (!cart) redirect("/cart");
  // An order already exists: only an exact retry, which returns it, is offered.
  if (cart.submitted) return <OrderCheck bag={cart} />;
  // The cart page explains each line that needs a decision; never adjust it here.
  if (!cart.items.length || needsAttention(cart)) redirect("/cart");
  return (
    <CheckoutForm
      action={startCheckout}
      review={cart.review}
      currency={cart.currency}
      subtotal={cart.subtotal}
      recovery={<Recovery bag={cart} trade={false} />}
      heading={
        <>
          <BagSteps checkout />
          <Heading title="Checkout">
            Add your contact details, choose pickup or delivery, then check the
            total and place your test order. No real payment is taken.
          </Heading>
        </>
      }
      lines={
        <ul className="summary-lines">
          {cart.items.map((i) => (
            <SummaryLine
              key={i.variantId}
              line={i}
              total={
                <RetailMoney amount={i.lineTotal} currency={cart.currency} />
              }
            />
          ))}
        </ul>
      }
    />
  );
}
