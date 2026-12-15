import Link from "next/link";
import { Field, Heading, Empty } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, requirePerm, seg } from "@/lib/api";
import { threadChange } from "@/lib/relationships-actions";
import { queueQuery, readQueue, type Paged, type Params } from "@/lib/queue";
import { Pager, QueueControls } from "@/components/queue-controls";
import { manualChannels } from "@hair/shared";

const keys = { q: "q", status: "show", offset: "offset" };
export default async function Inbox({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await requirePerm("communications.manage");
  const params = await searchParams;
  const state = readQueue(params, keys, "ALL", ["ALL"]);
  const r = await call<
    Paged<{
      id: string;
      channel: keyof typeof manualChannels;
      customer: { name: string; phone: string };
    }>
  >(`admin/conversations?${queueQuery(state)}`);
  return (
    <>
      <Heading eyebrow="Relationships / Assisted sales" title="Manual inbox">
        Record contact and attribution internally. Nothing here sends a message
        to a customer.
      </Heading>
      <p className="actions">
        <Link href="/inbox/notices">Review offline notices</Link>
        <SimulationLink />
      </p>
      <div className="split">
        <section className="panel stack">
          <h2>Conversations</h2>
          <QueueControls
            path="/inbox"
            params={params}
            keys={keys}
            state={state}
            label="Find conversations"
            searchLabel="Search by name or phone"
            submitLabel="Search conversations"
          />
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
            <Empty
              title={state.q ? "No matching conversations" : "No conversations"}
            >
              {state.q
                ? "Check the spelling or phone number, or open a new record."
                : "Open an internal contact record to begin."}
            </Empty>
          )}
          <Pager
            path="/inbox"
            params={params}
            keys={keys}
            page={r}
            noun="conversations"
          />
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

async function SimulationLink() {
  const { enabled } = await call<{ enabled: boolean }>(
    "admin/whatsapp-simulations",
  );
  return enabled ? (
    <Link href="/inbox/simulate">Simulate WhatsApp enquiry</Link>
  ) : null;
}
