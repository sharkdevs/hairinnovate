import Link from "next/link";
import { Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { api, capability, ShopError } from "@/lib/api";
import { customerLogin, customerLogout } from "@/lib/account-actions";
export default async function Account() {
  const c = await capability("buyer");
  const user =
    c &&
    (await api<{ id: string; name: string }>("store/me", "GET", undefined, {
      Authorization: `Bearer ${c.token}`,
    }).catch((e) => {
      if (e instanceof ShopError && e.status === 401) return null;
      throw e;
    }));
  return (
    <>
      <Heading
        eyebrow="Human Hair Centre / Customers"
        title={user ? "Your account" : "Test account sign-in"}
      >
        {user ? (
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
      {user ? (
        <div className="panel stack max-w-xl">
          <h2>Customer workspace</h2>
          <p>
            Approved trade customers can review their quoted prices before
            placing a test order.
          </p>
          <div className="actions">
            <Link className="button" href="/cart">
              Open shopping bag
            </Link>
            <Link href="/track">Track an order</Link>
          </div>
          <form action={customerLogout}>
            <button className="button secondary">
              Sign out of customer account
            </button>
          </form>
        </div>
      ) : (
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
      )}
    </>
  );
}
