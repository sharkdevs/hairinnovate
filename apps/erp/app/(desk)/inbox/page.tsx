import Link from "next/link";
import { Field, Heading, Empty } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, requirePerm, seg, type List } from "@/lib/api";
import { threadChange } from "@/lib/relationships-actions";
import { manualChannels } from "@hair/shared";
export default async function Inbox() {
  await requirePerm("communications.manage");
  const r = await call<
    List<{
      id: string;
      channel: keyof typeof manualChannels;
      customer: { name: string; phone: string };
    }>
  >("admin/conversations");
  return (
    <>
      <Heading eyebrow="Relationships / Assisted sales" title="Manual inbox">
        Record contact and attribution internally. Nothing here sends a message
        to a customer.
      </Heading>
      <p>
        <Link href="/inbox/notices">Review offline notices</Link>
      </p>
      <div className="split">
        <section className="panel stack">
          <h2>Conversations</h2>
          {r.items.length ? (
            r.items.map((c) => (
              <div key={c.id} className="record">
                <Link href={`/inbox/${seg(c.id)}`}>{c.customer.name}</Link>
                <span>
                  {manualChannels[c.channel] ?? "Unrecognized channel"} ·{" "}
                  {c.customer.phone}
                </span>
              </div>
            ))
          ) : (
            <Empty title="No conversations">
              Open an internal contact record to begin.
            </Empty>
          )}
        </section>
        <section className="panel stack">
          <h2>Open a record</h2>
          <ActionForm action={threadChange.bind(null, "new", "")}>
            <Field label="Enquiry channel">
              <select name="channel" defaultValue="" required>
                <option value="" disabled>
                  Choose where the customer enquired
                </option>
                {Object.entries(manualChannels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Contact name">
              <input name="name" required maxLength={120} />
            </Field>
            <Field label="Phone number">
              <input name="phone" type="tel" required maxLength={35} />
            </Field>
            <Submit>Open contact record</Submit>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
