import { Field, Heading, localDate } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, seg, type List } from "@/lib/api";
import { SelectField, type Option } from "@/components/stock-fields";
import { threadChange } from "@/lib/relationships-actions";
import { manualChannels } from "@hair/shared";
type Thread = {
  channel: keyof typeof manualChannels;
  customer: { id: string; name: string; phone: string };
  assignments: { id: string; userId: string; createdAt: string }[];
  messages: { id: string; text: string; createdAt: string }[];
  touchpoints: {
    id: string;
    orderId: string;
    source: string;
    campaign: string | null;
  }[];
};
export default async function InboxRecord({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const u = await requirePerm("communications.manage"),
    { id } = await params;
  const [t, staff] = await Promise.all([
    call<Thread>(`admin/conversations/${seg(id)}`),
    call<List<Option>>("admin/conversation-assignees"),
  ]);
  const orders = has(u, "customers.manage")
    ? (
        await call<{ orders: { id: string; orderNumber: string }[] }>(
          `admin/customers/${seg(t.customer.id)}`,
        )
      ).orders
    : [];
  return (
    <>
      <Heading eyebrow="Manual inbox / Contact record" title={t.customer.name}>
        {manualChannels[t.channel] ?? "Unrecognized channel"} ·{" "}
        {t.customer.phone} · Manually recorded, no connected account
      </Heading>
      <div className="split">
        <section className="panel stack">
          <h2>Internal notes</h2>
          {!t.messages.length && <p>No notes recorded.</p>}
          {t.messages.map((m) => (
            <div className="callout" key={m.id}>
              <p>{m.text}</p>
              <small>{localDate(m.createdAt)} (Nairobi)</small>
            </div>
          ))}
          <ActionForm action={threadChange.bind(null, "note", id)}>
            <Field label="New internal note">
              <textarea name="note" maxLength={1000} required />
            </Field>
            <Submit>Save note (do not send)</Submit>
          </ActionForm>
        </section>
        <aside className="stack">
          <section className="panel stack">
            <h2>Assignment</h2>
            <p>
              {staff.items.find((s) => s.id === t.assignments[0]?.userId)
                ?.name ?? "No current assignment"}
            </p>
            <ActionForm action={threadChange.bind(null, "assign", id)}>
              <SelectField
                label="Team member"
                name="userId"
                options={staff.items}
              />
              <Submit>Assign record</Submit>
            </ActionForm>
          </section>
          <section className="panel stack">
            <h2>Order attribution</h2>
            {t.touchpoints.map((p) => (
              <p key={p.id}>
                {p.orderId} · {p.source}
                {p.campaign && ` · ${p.campaign}`}
              </p>
            ))}
            <ActionForm action={threadChange.bind(null, "order", id)}>
              <SelectField
                label="Related customer order"
                name="orderId"
                options={orders.map((o) => ({ id: o.id, name: o.orderNumber }))}
              />
              <Field label="Campaign (optional)">
                <input name="campaign" maxLength={80} />
              </Field>
              <Submit>Link order</Submit>
            </ActionForm>
          </section>
        </aside>
      </div>
    </>
  );
}
