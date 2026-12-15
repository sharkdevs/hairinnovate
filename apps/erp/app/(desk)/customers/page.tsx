import Link from "next/link";
import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, requirePerm, seg, type List } from "@/lib/api";
import { linkCustomer, saveCustomer } from "@/lib/customer-actions";
export default async function Customers({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string }>;
}) {
  await requirePerm("customers.manage");
  const n = Math.max(
    0,
    Math.min(
      100000,
      Number.parseInt((await searchParams).offset ?? "0", 10) || 0,
    ),
  );
  const r = await call<List<{ id: string; name: string; phone: string }>>(
    `admin/customers?limit=50&offset=${n}`,
  );
  return (
    <>
      <Heading eyebrow="Relationships / Contacts" title="Customers">
        Open branch profiles or match a customer by phone.
      </Heading>
      <div className="split">
        <section className="panel stack">
          <h2>Branch customers</h2>
          {r.items.length ? (
            r.items.map((c) => (
              <div className="record" key={c.id}>
                <Link href={`/customers/${seg(c.id)}`}>{c.name}</Link>
                <span>{c.phone}</span>
              </div>
            ))
          ) : (
            <Empty title="No customers">
              Add or match a contact to get started.
            </Empty>
          )}
          <div className="actions">
            {n > 0 && (
              <Link href={`/customers?offset=${Math.max(0, n - 50)}`}>
                Previous contacts
              </Link>
            )}
            {r.items.length === 50 && (
              <Link href={`/customers?offset=${n + 50}`}>Next contacts</Link>
            )}
          </div>
        </section>
        <section className="panel stack">
          <h2>Find or add contact</h2>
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
          <details>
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
        </section>
      </div>
    </>
  );
}
