import Link from "next/link";
import { Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, seg } from "@/lib/api";
import { updateCustomer } from "@/lib/customer-actions";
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
  jobs: { id: string; jobNumber: string; status: string }[];
  orders: { id: string; orderNumber: string; status: string }[];
};
export default async function CustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const u = await requirePerm("customers.manage"),
    { id } = await params,
    c = await call<Customer>(`admin/customers/${seg(id)}`);
  return (
    <>
      <Heading eyebrow="Customers / Profile" title={c.name}>
        {c.phone}
        {c.email && ` · ${c.email}`}
      </Heading>
      <div className="two">
        <section className="panel stack">
          <h2>Branch activity</h2>
          {!c.jobs.length && !c.orders.length && (
            <p>No linked jobs or orders.</p>
          )}
          {c.jobs.map((j) => (
            <p key={j.id}>
              {has(u, "services.manage") ? (
                <Link href={`/services/jobs/${seg(j.id)}`}>{j.jobNumber}</Link>
              ) : (
                j.jobNumber
              )}{" "}
              · {statusLabel(j.status)}
            </p>
          ))}
          {c.orders.map((o) => (
            <p key={o.id}>
              {has(u, "orders.read") ? (
                <Link href={`/orders/${seg(o.id)}`}>{o.orderNumber}</Link>
              ) : (
                o.orderNumber
              )}{" "}
              · {statusLabel(o.status)}
            </p>
          ))}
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
