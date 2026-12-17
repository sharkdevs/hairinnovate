import Link from "next/link";
import { Suspense } from "react";
import { Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, seg, type List } from "@/lib/api";
import { SelectField, type Option } from "@/components/stock-fields";
import { Pager, QueueControls } from "@/components/queue-controls";
import { threadChange } from "@/lib/relationships-actions";
import { queueQuery, readQueue, type Paged, type Params } from "@/lib/queue";
import { manualChannels } from "@hair/shared";
import { ProductLinks } from "./product-links";
type Thread = {
  channel: keyof typeof manualChannels;
  customer: { id: string; name: string; phone: string };
  assignments: { id: string; userId: string; createdAt: string }[];
};
type Message = {
  id: string;
  text: string;
  kind: string;
  actorId: string | null;
  createdAt: string;
};
type Touchpoint = {
  id: string;
  source: string;
  campaign: string | null;
  order: { id: string; orderNumber: string };
};
type OrderChoice = { id: string; orderNumber: string };
const noteKeys = { q: "nq", status: "ns", offset: "no" };
const linkKeys = { q: "lq", status: "ls", offset: "lo" };
const orderKeys = { q: "oq", status: "os", offset: "oo" };
export default async function InboxRecord({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Params>;
}) {
  const u = await requirePerm("communications.manage"),
    { id } = await params,
    query = await searchParams,
    path = `/inbox/${seg(id)}`,
    noteState = readQueue(query, noteKeys, "ALL", ["ALL"]),
    linkState = readQueue(query, linkKeys, "ALL", ["ALL"]),
    orderState = readQueue(query, orderKeys, "ALL", ["ALL"]),
    canViewCustomer = has(u, "customers.manage");
  const [t, staff, notes, links, orders] = await Promise.all([
    call<Thread>(`admin/conversations/${seg(id)}`),
    call<List<Option>>("admin/conversation-assignees"),
    call<Paged<Message>>(
      `admin/conversations/${seg(id)}/messages?${queueQuery(noteState)}`,
    ),
    call<Paged<Touchpoint>>(
      `admin/conversations/${seg(id)}/links?${queueQuery(linkState)}`,
    ),
    canViewCustomer
      ? call<Paged<OrderChoice>>(
          `admin/conversations/${seg(id)}/orders?${queueQuery(orderState)}`,
        )
      : Promise.resolve(null),
  ]);
  return (
    <div className="care">
      <Link className="care-back" href="/inbox">
        <span aria-hidden="true">‹</span>
        Back to the inbox
      </Link>
      <div className="care-top">
        <Heading
          eyebrow="Manual inbox / Contact record"
          title={t.customer.name}
        >
          {manualChannels[t.channel] ?? "Unrecognized channel"} ·{" "}
          {t.customer.phone} · Manually recorded. No account is connected.
          Nothing is sent.
        </Heading>
        {canViewCustomer && (
          <Link
            className="care-link"
            href={`/customers/${seg(t.customer.id)}`}
            prefetch={false}
          >
            View customer profile
          </Link>
        )}
      </div>
      <div className="care-split" data-wide-side>
        <section className="care-section" aria-labelledby="notes-title">
          <div className="care-section-head">
            <h2 id="notes-title">Enquiries and internal notes</h2>
          </div>
          {!notes.total && <p>No notes recorded.</p>}
          {!!notes.items.length && (
            <ol className="care-notes">
              {notes.items.map((m) => (
                <li className="care-note" data-kind={m.kind} key={m.id}>
                  <strong>
                    {m.kind === "SIMULATED_WHATSAPP_INBOUND"
                      ? "Simulated WhatsApp enquiry"
                      : m.kind === "MANUAL_NOTE"
                        ? "Internal note"
                        : statusLabel(m.kind)}
                  </strong>
                  <p>{m.text}</p>
                  <small>
                    Recorded by{" "}
                    {(m.actorId &&
                      staff.items.find((s) => s.id === m.actorId)?.name) ??
                      "Unknown staff member"}
                    {" · "}
                    {localDate(m.createdAt)} (Nairobi)
                  </small>
                </li>
              ))}
            </ol>
          )}
          <Pager
            path={path}
            params={query}
            keys={noteKeys}
            page={notes}
            noun="notes"
          />
          <ActionForm action={threadChange.bind(null, "note", id)}>
            <Field label="New internal note">
              <textarea name="note" maxLength={1000} required />
            </Field>
            <Submit>Save note (do not send)</Submit>
          </ActionForm>
        </section>
        <aside className="care-side" aria-label="Record actions">
          <section
            className="panel care-section"
            aria-labelledby="assign-title"
          >
            <h2 id="assign-title">Assignment</h2>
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
          <Suspense fallback={<p role="status">Searching the shop…</p>}>
            <ProductLinks path={path} params={query} />
          </Suspense>
          <section className="care-section" aria-labelledby="attribution-title">
            <h2 id="attribution-title">Order attribution</h2>
            {!!links.items.length && (
              <ul className="care-lines">
                {links.items.map((p) => (
                  <li key={p.id}>
                    {has(u, "orders.read") ? (
                      <Link href={`/orders/${seg(p.order.id)}`}>
                        {p.order.orderNumber}
                      </Link>
                    ) : (
                      p.order.orderNumber
                    )}
                    {" · "}
                    {p.source}
                    {p.campaign && ` · ${p.campaign}`}
                  </li>
                ))}
              </ul>
            )}
            <Pager
              path={path}
              params={query}
              keys={linkKeys}
              page={links}
              noun="linked orders"
            />
            {orders ? (
              <>
                <QueueControls
                  path={path}
                  params={query}
                  keys={orderKeys}
                  state={orderState}
                  label="Find an order to link"
                  searchLabel="Find an order by reference (HI-…)"
                  submitLabel="Search orders"
                />
                {!orders.items.length && (
                  <p>
                    {orderState.q
                      ? "No order for this customer in this branch matches that reference."
                      : "This customer has no order in this branch yet."}
                  </p>
                )}
                <ActionForm action={threadChange.bind(null, "order", id)}>
                  <SelectField
                    label="Related customer order"
                    name="orderId"
                    options={orders.items.map((o) => ({
                      id: o.id,
                      name: o.orderNumber,
                    }))}
                  />
                  <Field label="Campaign (optional)">
                    <input name="campaign" maxLength={80} />
                  </Field>
                  <Submit>Link order</Submit>
                </ActionForm>
                <Pager
                  path={path}
                  params={query}
                  keys={orderKeys}
                  page={orders}
                  noun="matching orders"
                />
              </>
            ) : (
              <p className="muted">
                Finding a customer order to link needs customer profile access.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
