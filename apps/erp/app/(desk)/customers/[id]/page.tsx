import Link from "next/link";
import { Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, seg } from "@/lib/api";
import { updateCustomer } from "@/lib/customer-actions";
import { queueQuery, readQueue, type Paged, type Params } from "@/lib/queue";
import { Pager, QueueControls } from "@/components/queue-controls";
type Customer = {
  name: string;
  phone: string;
  email: string | null;
  addresses: { id: string; label: string; address: string }[];
  consents: {
    channel: string;
    purpose: string;
    granted: boolean;
    createdAt: string;
  }[];
};
type Activity = { id: string; status: string; createdAt: string };
const orderKeys = { q: "oq", status: "os", offset: "oo" };
const jobKeys = { q: "jq", status: "js", offset: "jo" };
export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Params>;
}) {
  const u = await requirePerm("customers.manage"),
    { id } = await params,
    query = await searchParams,
    orderState = readQueue(query, orderKeys, "ALL", ["ALL"]),
    jobState = readQueue(query, jobKeys, "ALL", ["ALL"]),
    path = `/customers/${seg(id)}`;
  const [c, orders, jobs] = await Promise.all([
    call<Customer>(`admin/customers/${seg(id)}`),
    call<Paged<Activity & { orderNumber: string }>>(
      `admin/customers/${seg(id)}/orders?${queueQuery(orderState)}`,
    ),
    call<Paged<Activity & { jobNumber: string }>>(
      `admin/customers/${seg(id)}/jobs?${queueQuery(jobState)}`,
    ),
  ]);
  return (
    <>
      <Heading eyebrow="Customers / Profile" title={c.name}>
        {c.phone}
        {c.email && ` · ${c.email}`}
      </Heading>
      <div className="two">
        <section className="panel stack">
          <h2>Branch activity</h2>
          {!orders.total && !jobs.total && !orderState.q && !jobState.q && (
            <p>No linked jobs or orders.</p>
          )}
          <h3>Orders</h3>
          <QueueControls
            path={path}
            params={query}
            keys={orderKeys}
            state={orderState}
            label="Find customer orders"
            searchLabel="Find an order by reference"
            submitLabel="Search orders"
          />
          {!orders.items.length && orderState.q && (
            <p>No order in this branch matches that reference.</p>
          )}
          {orders.items.map((o) => (
            <p key={o.id}>
              {has(u, "orders.read") ? (
                <Link href={`/orders/${seg(o.id)}`}>{o.orderNumber}</Link>
              ) : (
                o.orderNumber
              )}{" "}
              · {statusLabel(o.status)} · {localDate(o.createdAt)} (Nairobi)
            </p>
          ))}
          <Pager
            path={path}
            params={query}
            keys={orderKeys}
            page={orders}
            noun="orders"
          />
          <h3>Service jobs</h3>
          <QueueControls
            path={path}
            params={query}
            keys={jobKeys}
            state={jobState}
            label="Find customer service jobs"
            searchLabel="Find a job by number"
            submitLabel="Search jobs"
          />
          {!jobs.items.length && jobState.q && (
            <p>No job in this branch matches that number.</p>
          )}
          {jobs.items.map((j) => (
            <p key={j.id}>
              {has(u, "services.manage") ? (
                <Link href={`/services/jobs/${seg(j.id)}`}>{j.jobNumber}</Link>
              ) : (
                j.jobNumber
              )}{" "}
              · {statusLabel(j.status)} · {localDate(j.createdAt)} (Nairobi)
            </p>
          ))}
          <Pager
            path={path}
            params={query}
            keys={jobKeys}
            page={jobs}
            noun="jobs"
          />
          <h2>Addresses</h2>
          {c.addresses.map((a) => (
            <p key={a.id}>
              {a.label}: {a.address}
            </p>
          ))}
          <details>
            <summary>Add address</summary>
            <ActionForm action={updateCustomer.bind(null, id, "address")}>
              <Field label="Address label">
                <input name="label" maxLength={80} required />
              </Field>
              <Field label="Address">
                <textarea name="address" maxLength={500} required />
              </Field>
              <Submit>Save address</Submit>
            </ActionForm>
          </details>
        </section>
        <section className="panel stack">
          <h2>Consent history</h2>
          {!c.consents.length && <p>No consent recorded.</p>}
          {c.consents.map((r, i) => (
            <p key={i}>
              {r.granted ? "Granted" : "Withdrawn"}: {statusLabel(r.channel)} /{" "}
              {statusLabel(r.purpose)} · {localDate(r.createdAt)}
            </p>
          ))}
          <details>
            <summary>Record consent decision</summary>
            <ActionForm action={updateCustomer.bind(null, id, "consent")}>
              <Field label="Channel">
                <select name="channel">
                  {["WHATSAPP", "SMS", "EMAIL", "PHOTO"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </Field>
              <Field label="Purpose">
                <select name="purpose">
                  {["TRANSACTIONAL", "MARKETING", "INTAKE"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </Field>
              <p className="muted">Photo consent applies to intake only.</p>
              <Field label="Customer decision">
                <select name="decision" required defaultValue="">
                  <option value="" disabled>
                    Choose…
                  </option>
                  <option value="GRANTED">Granted</option>
                  <option value="WITHDRAWN">Withdrawn</option>
                </select>
              </Field>
              <Field label="Evidence">
                <textarea name="evidence" maxLength={300} required />
              </Field>
              <Submit>Save decision</Submit>
            </ActionForm>
          </details>
        </section>
      </div>
    </>
  );
}
