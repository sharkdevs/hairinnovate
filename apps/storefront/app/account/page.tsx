import Link from "next/link";
import type { BuyerOrders } from "@hair/contracts/account";
import { Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import {
  api,
  buyerAccount,
  capability,
  signInStamp,
  ShopError,
} from "@/lib/api";
import { customerLogin, customerLogout } from "@/lib/account-actions";
import { OrderHistory } from "./order-history";
export default async function Account({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string | string[] }>;
}) {
  const c = await capability("buyer");
  const signIn = signInStamp(c);
  const user = await buyerAccount(c);
  const { offset } = await searchParams;
  const start =
    typeof offset === "string" &&
    /^\d{1,6}$/.test(offset) &&
    Number(offset) <= 100000
      ? Number(offset)
      : 0;
  const orders =
    user &&
    c &&
    (await api<BuyerOrders>(`store/orders?offset=${start}`, "GET", undefined, {
      Authorization: `Bearer ${c.token}`,
    }).catch((e) => {
      if (e instanceof ShopError && e.status === 401) return null;
      throw e;
    }));
  const signedIn = user && signIn && orders;
  async function signOut() {
    "use server";
    return customerLogout(signIn);
  }
  return (
    <>
      <Heading title={signedIn ? "Your account" : "Test account sign-in"}>
        {signedIn ? (
          `Welcome, ${user.name}.`
        ) : (
          <>
            <p id="test-account">
              Sign in only with the test account provided for this pilot. Never
              enter your personal phone number or password.
            </p>
            <p>
              <Link href="/shop">Shop as a guest</Link> to check out at retail
              prices without signing in.
            </p>
          </>
        )}
      </Heading>
      {signedIn ? (
        <div className="split">
          <OrderHistory
            orders={orders}
            signIn={signIn}
            cartId={(await capability("bag"))?.id ?? null}
          />
          <div className="panel stack min-w-0">
            <h2>Customer workspace</h2>
            <div>
              <strong>{user.name}</strong>
              <p>{user.phone}</p>
              {user.settingsEnabled && (
                <Link href="/account/details">
                  Details and marketing preferences
                </Link>
              )}
            </div>
            <p>
              Approved trade customers can review their quoted prices before
              placing a test order.
            </p>
            <div className="actions">
              <Link className="button" href="/cart">
                Open your cart
              </Link>
              <Link href="/track">Track an order</Link>
            </div>
            <p className="muted">
              Signing out closes tracking. If you have an order open, use Track
              an order to save its reference and private code before you leave.
            </p>
            <ActionForm action={signOut}>
              <Submit secondary>Sign out of customer account</Submit>
            </ActionForm>
          </div>
        </div>
      ) : (
        <div className="stack max-w-xl">
          {c && (
            <ActionForm action={signOut}>
              <p>
                Your sign-in has expired. Sign in again or clear the expired
                sign-in to shop as a guest.
              </p>
              <Submit secondary>Continue as a guest</Submit>
            </ActionForm>
          )}
          <ActionForm action={customerLogin} className="panel form max-w-xl">
            <Field label="Phone number">
              <input
                name="phone"
                type="tel"
                aria-describedby="test-account"
                autoComplete="username"
                required
                maxLength={48}
              />
            </Field>
            <Field label="Password">
              <input
                name="password"
                type="password"
                aria-describedby="test-account"
                autoComplete="current-password"
                required
                maxLength={256}
              />
            </Field>
            <Submit>Sign in</Submit>
          </ActionForm>
        </div>
      )}
    </>
  );
}
