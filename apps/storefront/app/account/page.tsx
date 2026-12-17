import Link from "next/link";
import type { BuyerAccount, BuyerOrders } from "@hair/contracts/account";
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
import { Streamed, settleWithin, streamBudgetMs } from "@/lib/streaming";
import { AccountSkeleton, HistorySkeleton } from "@/components/skeletons";
import { OrderHistory } from "./order-history";

export default async function Account({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string | string[] }>;
}) {
  const c = await capability("buyer");
  const { offset } = await searchParams;
  const start =
    typeof offset === "string" &&
    /^\d{1,6}$/.test(offset) &&
    Number(offset) <= 100000
      ? Number(offset)
      : 0;
  const signIn = signInStamp(c);
  const cartId = (await capability("bag"))?.id ?? null;
  // Both start together. A guest has nothing to fetch, and the workspace never waits for the order history.
  const user = buyerAccount(c);
  const orders: Promise<BuyerOrders | null> = c
    ? api<BuyerOrders>(`store/orders?offset=${start}`, "GET", undefined, {
        Authorization: `Bearer ${c.token}`,
      }).catch((e) => {
        if (e instanceof ShopError && e.status === 401) return null;
        throw e;
      })
    : Promise.resolve(null);
  // Only rendered for a signed-in buyer; a guest or expired sign-in never shows or awaits it.
  orders.catch(() => undefined);
  const settled = await settleWithin(streamBudgetMs, { user, orders });
  return (
    <Streamed
      settled={settled.user}
      request={user}
      fallback={<AccountSkeleton />}
    >
      {(account) =>
        account && signIn ? (
          <Workspace
            user={account}
            signIn={signIn}
            history={
              <Streamed
                settled={settled.orders}
                request={orders}
                fallback={<HistorySkeleton />}
              >
                {(list) =>
                  list ? (
                    <OrderHistory
                      orders={list}
                      signIn={signIn}
                      cartId={cartId}
                    />
                  ) : (
                    <ExpiredHistory />
                  )
                }
              </Streamed>
            }
          />
        ) : (
          <SignIn signIn={signIn} saved={!!c} />
        )
      }
    </Streamed>
  );
}

/** The sign-in ran out between reading the account and its orders: nothing private is shown. */
function ExpiredHistory() {
  return (
    <section className="stack min-w-0" aria-labelledby="your-orders">
      <h2 id="your-orders">Your orders</h2>
      <p role="alert" className="notice error">
        Your sign-in has expired, so your orders can’t be shown.{" "}
        <Link href="/account">Sign in again</Link>
      </p>
    </section>
  );
}

function Workspace({
  user,
  signIn,
  history,
}: {
  user: BuyerAccount;
  signIn: string;
  history: React.ReactNode;
}) {
  async function signOut() {
    "use server";
    return customerLogout(signIn);
  }
  return (
    <>
      <Heading title="Your account">{`Welcome, ${user.name}.`}</Heading>
      <div className="split">
        {history}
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
            Signing out closes tracking. If you have an order open, use Track an
            order to save its reference and private code before you leave.
          </p>
          <ActionForm action={signOut}>
            <Submit secondary>Sign out of customer account</Submit>
          </ActionForm>
        </div>
      </div>
    </>
  );
}

function SignIn({
  signIn,
  saved,
}: {
  signIn: string | null;
  /** A sign-in was saved on this device, even if it has since expired. */
  saved: boolean;
}) {
  async function signOut() {
    "use server";
    return customerLogout(signIn);
  }
  return (
    <>
      <Heading title="Test account sign-in">
        <p id="test-account">
          Sign in only with the test account provided for this pilot. Never
          enter your personal phone number or password.
        </p>
        <p>
          <Link href="/shop">Shop as a guest</Link> to check out at retail
          prices without signing in.
        </p>
      </Heading>
      <div className="stack max-w-xl">
        {saved && (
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
    </>
  );
}
