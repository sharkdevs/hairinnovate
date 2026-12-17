import { redirect } from "next/navigation";
import { Heading } from "@hair/ui";
import {
  api,
  buyerAccount,
  capability,
  isGone,
  segment,
  signInStamp,
  type ReviewedCart,
} from "@/lib/api";
import { needsAttention } from "@/lib/bag-review";
import { BagSteps } from "@/components/bag-steps";
import { CheckoutForm } from "@/components/checkout-form";
import { RetailMoney } from "@/components/retail-money";
import { SummaryLine } from "@/components/selection-line";
import {
  checkoutActionFor,
  OrderCheck,
  Recovery,
} from "@/components/submitted-bag";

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
  const buyer = await capability("buyer");
  const profile = await buyerAccount(buyer);
  if (buyer && !profile)
    return (
      <div className="panel stack">
        <Heading title="Sign in again">
          Your sign-in expired. Your cart is still here. Sign in again or choose
          guest checkout from your account.
        </Heading>
        <a className="button" href="/account">
          Customer account
        </a>
        <a href="/cart">Return to cart</a>
      </div>
    );
  const binding = {
    original: cart.id,
    signIn: signInStamp(buyer),
    accountKey: profile?.accountKey,
  };
  const account = profile
    ? { name: profile.name, phone: profile.phone }
    : undefined;
  // An order already exists: only an exact retry, which returns it, is offered.
  if (cart.submitted)
    return <OrderCheck bag={cart} binding={binding} account={account} />;
  // The cart page explains each line that needs a decision; never adjust it here.
  if (!cart.items.length || needsAttention(cart)) redirect("/cart");
  return (
    <CheckoutForm
      action={checkoutActionFor(binding, false)}
      account={account}
      review={cart.review}
      currency={cart.currency}
      subtotal={cart.subtotal}
      recovery={<Recovery binding={binding} account={account} trade={false} />}
      heading={
        <>
          <BagSteps checkout />
          <Heading title="Checkout">
            {account ? "Review" : "Add"} your contact details, choose pickup or
            delivery, then check the total and place your test order. No real
            payment is taken.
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
