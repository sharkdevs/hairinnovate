import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import type { BuyerSettings, MarketingChannel } from "@hair/contracts/account";
import { Field, Heading } from "@hair/ui";
import { ActionForm, Submit, type Result } from "@hair/ui/forms";
import { saveSettings } from "@/lib/account-actions";
import { api, capability, ShopError, signInStamp } from "@/lib/api";

const channels = {
  SMS: "SMS",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
} satisfies Record<MarketingChannel, string>;

export default async function Details() {
  const buyer = await capability("buyer");
  const signIn = signInStamp(buyer);
  if (!buyer || !signIn) redirect("/account");
  const settings = await api<BuyerSettings>(
    "store/account/settings",
    "GET",
    undefined,
    {
      Authorization: `Bearer ${buyer.token}`,
    },
  ).catch((e: unknown) => {
    if (e instanceof ShopError && e.status === 401) redirect("/account");
    if (e instanceof ShopError && e.status === 404) notFound();
    throw e;
  });
  const { version, marketing } = settings;
  function actionFor(channel?: MarketingChannel) {
    const key = randomUUID();
    return async function save(_: Result, form: FormData) {
      "use server";
      return saveSettings(signIn!, version, key, channel, form);
    };
  }
  return (
    <>
      <Heading title="Account details">
        Synthetic pilot only. Use a fictional name. No messages will be sent.
      </Heading>
      <div className="split">
        <section className="stack min-w-0" aria-labelledby="details">
          <h2 id="details">Your details</h2>
          <ActionForm action={actionFor()} className="form panel">
            <div>
              <strong>Sign-in phone</strong>
              <p>{settings.phone}</p>
            </div>
            <Field label="Full name">
              <input
                key={settings.name}
                name="name"
                defaultValue={settings.name}
                required
                maxLength={120}
                autoComplete="off"
              />
            </Field>
            <p className="muted">
              This updates the name for future orders. Your sign-in details,
              earlier orders and marketing choices stay the same.
            </p>
            <Submit>Save name</Submit>
          </ActionForm>
          <Link href="/account">Back to your account</Link>
        </section>
        <section className="stack min-w-0" aria-labelledby="marketing">
          <h2 id="marketing">Marketing preferences</h2>
          <p>
            Choose separately for each channel. No choice means no permission.
            You can decline at any time. These choices do not affect order
            updates.
          </p>
          {(Object.keys(channels) as MarketingChannel[]).map((channel) => {
            const label = channels[channel],
              current = marketing[channel];
            return (
              <ActionForm
                key={channel}
                className="panel form"
                action={actionFor(channel)}
              >
                <fieldset className="stack" key={version}>
                  <legend>
                    <strong>{label} marketing</strong>
                  </legend>
                  <p>
                    {current === null
                      ? "No choice recorded"
                      : current
                        ? "Current choice: Allowed"
                        : "Current choice: Declined"}
                  </p>
                  <label className="check">
                    <input type="radio" name="choice" value="allow" required />
                    Allow {label} marketing
                  </label>
                  <label className="check">
                    <input
                      type="radio"
                      name="choice"
                      value="decline"
                      required
                    />
                    Decline {label} marketing
                  </label>
                  <Submit secondary>Save {label} choice</Submit>
                </fieldset>
              </ActionForm>
            );
          })}
        </section>
      </div>
    </>
  );
}
