import Link from "next/link";
import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, requirePerm, seg } from "@/lib/api";
import { linkCustomer, saveCustomer } from "@/lib/customer-actions";
import { queueQuery, readQueue, type Paged, type Params } from "@/lib/queue";
import { Pager, QueueControls } from "@/components/queue-controls";

const keys = { q: "q", status: "show", offset: "offset" };
export default async function Customers({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await requirePerm("customers.manage");
  const params = await searchParams;
  const state = readQueue(params, keys, "ALL", ["ALL"]);
  const r = await call<Paged<{ id: string; name: string; phone: string }>>(
    `admin/customers?${queueQuery(state)}`,
  );
  return (
    <div className="care">
      <Heading eyebrow="Relationships / Contacts" title="Customers">
        Open branch profiles or match a customer by phone.
      </Heading>
      <div className="care-split">
        <section className="care-register" aria-labelledby="customers-title">
          <div className="care-register-head">
            <h2 id="customers-title">Branch customers</h2>
          </div>
          <QueueControls
            path="/customers"
            params={params}
            keys={keys}
            state={state}
            label="Find branch customers"
            searchLabel="Search by name or phone"
            submitLabel="Search customers"
          />
          {r.items.length ? (
            <div className="care-rows care-rows--people">
              <div className="care-cols" aria-hidden="true">
                <span>Customer</span>
                <span>Phone</span>
              </div>
              {r.items.map((c) => (
                <div className="care-row" key={c.id}>
                  <p className="care-lead">
                    <Link
                      className="care-stretch"
                      href={`/customers/${seg(c.id)}`}
                    >
                      {c.name}
                    </Link>
                  </p>
                  <p className="care-cell">
                    <span className="care-k">Phone </span>
                    <span className="care-v care-num">{c.phone}</span>
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <Empty title={state.q ? "No matching customers" : "No customers"}>
              {state.q
                ? "Check the spelling or phone number, or add the contact."
                : "Add or match a contact to get started."}
            </Empty>
          )}
          <Pager
            path="/customers"
            params={params}
            keys={keys}
            page={r}
            noun="contacts"
          />
        </section>
        <aside className="care-side" aria-labelledby="add-contact-title">
          <section className="care-section">
            <h2 id="add-contact-title">Find or add contact</h2>
            <ActionForm action={saveCustomer}>
              <Field label="Full name">
                <input name="name" required maxLength={120} />
              </Field>
              <Field label="Phone number">
                <input name="phone" type="tel" required maxLength={35} />
              </Field>
              <Field label="Email (optional)">
                <input name="email" type="email" maxLength={254} />
              </Field>
              <Submit>Find or add customer</Submit>
            </ActionForm>
          </section>
          <details className="care-disclosure">
            <summary>Verify an existing customer for this branch</summary>
            <ActionForm action={linkCustomer}>
              <Field label="Verified customer name">
                <input name="name" required maxLength={120} />
              </Field>
              <Field label="Verified phone number">
                <input type="tel" name="phone" required maxLength={35} />
              </Field>
              <Field label="Verification evidence (no identity document numbers)">
                <textarea name="evidence" required maxLength={300} />
              </Field>
              <label className="check">
                <input type="checkbox" name="confirm" required />I verified the
                customer in person and confirm the branch link.
              </label>
              <Submit>Link verified profile</Submit>
            </ActionForm>
          </details>
        </aside>
      </div>
    </div>
  );
}
