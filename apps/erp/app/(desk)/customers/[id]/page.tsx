import Link from "next/link";
import { Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, seg } from "@/lib/api";
import { updateCustomer } from "@/lib/customer-actions";
import { openedBy, SIGN_IN_FIELD } from "@/lib/sign-in-guard";
import { queueQuery, readQueue, type Paged, type Params } from "@/lib/queue";
import { Pager, QueueControls } from "@/components/queue-controls";
import { Lozenge } from "@/components/care";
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
  const activity = (
    rows: (Activity & { reference: string })[],
    href: ((id: string) => string) | null,
    dateLabel: string,
  ) => (
    <div className="care-rows care-rows--history">
      <div className="care-cols" aria-hidden="true">
        <span>Reference</span>
        <span>Status</span>
        <span className="care-end">{dateLabel} (Nairobi)</span>
      </div>
      {rows.map((row) => (
        <div className="care-row" key={row.id}>
          <p className="care-lead care-num">
            {href ? (
              <Link className="care-stretch" href={href(row.id)}>
                {row.reference}
              </Link>
            ) : (
              row.reference
            )}
          </p>
          <p className="care-cell">
            <span className="care-k">Status </span>
            <Lozenge status={row.status} />
          </p>
          <p className="care-cell care-end">
            <span className="care-k">{dateLabel} </span>
            <span className="care-v care-num">
              {localDate(row.createdAt)}{" "}
              <span className="care-sub">(Nairobi)</span>
            </span>
          </p>
        </div>
      ))}
    </div>
  );
  return (
    <div className="care">
      <Link className="care-back" href="/customers">
        <span aria-hidden="true">‹</span>
        Back to customers
      </Link>
      <Heading eyebrow="Customers / Profile" title={c.name}>
        {c.phone}
        {c.email && ` · ${c.email}`}
      </Heading>
      <div className="care-split">
        <div className="care-main">
          {!orders.total && !jobs.total && !orderState.q && !jobState.q && (
            <p className="care-note-line">No linked jobs or orders.</p>
          )}
          <section className="care-register" aria-labelledby="orders-title">
            <div className="care-register-head">
              <h2 id="orders-title">Orders</h2>
              <p className="care-count">Branch activity</p>
            </div>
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
            {!!orders.items.length &&
              activity(
                orders.items.map((o) => ({ ...o, reference: o.orderNumber })),
                has(u, "orders.read") ? (oid) => `/orders/${seg(oid)}` : null,
                "Placed",
              )}
            <Pager
              path={path}
              params={query}
              keys={orderKeys}
              page={orders}
              noun="orders"
            />
          </section>
          <section className="care-register" aria-labelledby="jobs-title">
            <div className="care-register-head">
              <h2 id="jobs-title">Service jobs</h2>
            </div>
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
            {!!jobs.items.length &&
              activity(
                jobs.items.map((j) => ({ ...j, reference: j.jobNumber })),
                has(u, "services.manage")
                  ? (jid) => `/services/jobs/${seg(jid)}`
                  : null,
                "Opened",
              )}
            <Pager
              path={path}
              params={query}
              keys={jobKeys}
              page={jobs}
              noun="jobs"
            />
          </section>
        </div>
        <aside className="care-side" aria-label="Contact details">
          <section className="care-section" aria-labelledby="consent-title">
            <h2 id="consent-title">Consent history</h2>
            {!c.consents.length && <p>No consent recorded.</p>}
            {!!c.consents.length && (
              <ul className="care-lines care-consent">
                {c.consents.map((r, i) => (
                  <li key={i}>
                    <Lozenge status={r.granted ? "GRANTED" : "WITHDRAWN"}>
                      {r.granted ? "Granted" : "Withdrawn"}
                    </Lozenge>
                    <span className="care-sr">: </span>
                    {statusLabel(r.channel)} / {statusLabel(r.purpose)} ·{" "}
                    {localDate(r.createdAt)}
                  </li>
                ))}
              </ul>
            )}
            <details className="care-disclosure">
              <summary>Record consent decision</summary>
              <ActionForm action={updateCustomer.bind(null, id, "consent")}>
                <input type="hidden" name={SIGN_IN_FIELD} value={openedBy(u)} />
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
          <section className="care-section" aria-labelledby="addresses-title">
            <h2 id="addresses-title">Addresses</h2>
            {!!c.addresses.length && (
              <ul className="care-lines">
                {c.addresses.map((a) => (
                  <li key={a.id}>
                    {a.label}: {a.address}
                  </li>
                ))}
              </ul>
            )}
            <details className="care-disclosure">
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
        </aside>
      </div>
    </div>
  );
}
