import Link from "next/link";
import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { Empty, Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, seg, StaffError, type List } from "@/lib/api";
import { addIntakeCustomer, intake } from "@/lib/service-actions";
import type { Paged, RequestRow, Service } from "@/lib/jobs";
import { SelectField } from "@/components/stock-fields";
import { Lens } from "@/components/care";
import { specificationRows } from "@/lib/specification";

type Customer = { id: string; name: string; phone: string };
const afterReceipt = <Link href="/services">Return to the service desk</Link>;
const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 80) ?? "";

function IntakeFields({ children }: { children: ReactNode }) {
  return (
    <>
      <fieldset className="care-step">
        <legend>Customer and service</legend>
        {children}
      </fieldset>
      <fieldset className="care-step">
        <legend>Item received</legend>
        <Field label="Item description">
          <input name="itemDescription" maxLength={500} required />
        </Field>
        <Field label="Condition at intake">
          <textarea name="condition" maxLength={1000} required />
        </Field>
        <Field label="Accessories (one per line)">
          <textarea name="accessories" maxLength={1500} />
        </Field>
        <Field label="Work instructions">
          <textarea name="instructions" maxLength={1500} required />
        </Field>
      </fieldset>
      <fieldset className="care-step">
        <legend>Collection</legend>
        <div className="two">
          <Field label="Expected collector name">
            <input name="collector" maxLength={120} required />
          </Field>
          <Field label="Due date and time (Nairobi, optional)">
            <input type="datetime-local" name="due" />
          </Field>
        </div>
      </fieldset>
      <div>
        <Submit>Create job and issue receipt</Submit>
      </div>
    </>
  );
}

function Unavailable({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="care-form">
      <Empty title={title}>{children}</Empty>
      <div>
        <Link className="button secondary" href="/services">
          Back to the service desk
        </Link>
      </div>
    </div>
  );
}

async function loadRequest(id: string) {
  try {
    return await call<RequestRow>(`admin/service-requests/${seg(id)}`);
  } catch (e) {
    if (e instanceof StaffError && (e.status === 404 || e.status === 400))
      return null;
    throw e;
  }
}

export default async function Intake({
  searchParams,
}: {
  searchParams: Promise<{ request?: string | string[]; q?: string | string[] }>;
}) {
  const u = await requirePerm("services.manage"),
    params = await searchParams,
    request = one(params.request),
    term = one(params.q);
  return (
    <div className="care">
      <Link className="care-back" href="/services">
        <span aria-hidden="true">‹</span>
        Service desk
      </Link>
      <Heading eyebrow="Service desk / Custody" title="Record intake">
        Record the piece as received and give the private receipt to the
        customer.
      </Heading>
      {request ? (
        <RequestIntake id={request} />
      ) : (
        <WalkIn canSearch={has(u, "customers.manage")} term={term} />
      )}
    </div>
  );
}

async function RequestIntake({ id }: { id: string }) {
  const r = await loadRequest(id);
  if (!r)
    return (
      <Unavailable title="Request not available">
        This request is not in your branch or no longer exists. Check the
        reference in the service request list.
      </Unavailable>
    );
  if (r.status !== "REQUESTED")
    return (
      <Unavailable title="This request was already received">
        {r.reference} is {statusLabel(r.status).toLowerCase()}
        {r.job ? (
          <>
            {" "}
            as job{" "}
            <Link href={`/services/jobs/${seg(r.job.id)}`}>
              {r.job.jobNumber}
            </Link>
          </>
        ) : null}
        .
      </Unavailable>
    );
  if (!r.serviceType.active)
    return (
      <Unavailable title="This service is no longer offered">
        {r.reference} asks for {r.serviceType.name}, which has been retired.
        Reactivate it under{" "}
        <Link href="/services/types">Service types and prices</Link> before
        recording intake, or agree another service with the customer.
      </Unavailable>
    );
  return (
    <div className="care-split care-split--brief">
      <section className="care-brief" aria-labelledby="request-brief-title">
        <p className="care-k">Online request</p>
        <h2 id="request-brief-title">Request {r.reference}</h2>
        <dl className="care-dl">
          <div>
            <dt>Customer</dt>
            <dd>{r.name}</dd>
          </div>
          <div>
            <dt>Service</dt>
            <dd>{r.serviceType.name}</dd>
          </div>
          <div>
            <dt>Request</dt>
            <dd>{r.description}</dd>
          </div>
          <div>
            <dt>Requested</dt>
            <dd>{localDate(r.createdAt)} (Nairobi)</dd>
          </div>
        </dl>
        {!!specificationRows(r.specification).length && (
          <ul className="care-specs">
            {specificationRows(r.specification).map(({ key, label, value }) => (
              <li className="care-spec" key={key}>
                {label}: {value}
              </li>
            ))}
          </ul>
        )}
      </section>
      <ActionForm
        action={intake.bind(null, randomUUID())}
        className="form care-form"
        afterReceipt={afterReceipt}
      >
        <IntakeFields>
          <input name="requestId" type="hidden" value={r.id} />
          <Field label="Phone number verified with customer in person">
            <input
              type="tel"
              name="verifiedPhone"
              autoComplete="off"
              maxLength={35}
              required
            />
          </Field>
        </IntakeFields>
      </ActionForm>
    </div>
  );
}

async function WalkIn({
  canSearch,
  term,
}: {
  canSearch: boolean;
  term: string;
}) {
  const [types, found] = await Promise.all([
    call<List<Service>>("service-types"),
    canSearch
      ? call<Paged<Customer>>(
          `admin/customers?limit=50&q=${encodeURIComponent(term)}`,
        )
      : Promise.resolve(null),
  ]);
  const matches = found?.items ?? [];
  const names = new Map<string, number>();
  for (const c of matches) names.set(c.name, (names.get(c.name) ?? 0) + 1);
  // The phone number is only added when two contacts share a name.
  const options = matches.map((c) => ({
    id: c.id,
    name: (names.get(c.name) ?? 0) > 1 ? `${c.name} · ${c.phone}` : c.name,
  }));
  return (
    <div
      className="care-split care-split--brief"
      data-solo={!matches.length || undefined}
    >
      <section className="care-section" aria-labelledby="find-contact-title">
        <h2 id="find-contact-title">Find an existing contact</h2>
        {canSearch ? (
          <form
            method="get"
            action="/services/intake"
            role="search"
            aria-label="Find an existing contact"
            className="care-search"
          >
            <div className="care-search-field">
              <Field label="Search by name or phone">
                <input
                  type="search"
                  name="q"
                  defaultValue={term}
                  maxLength={80}
                  placeholder="Search by name or phone…"
                />
              </Field>
              <Lens />
            </div>
            <div className="care-chips">
              <button type="submit" className="button secondary care-apply">
                Find contact
              </button>
            </div>
          </form>
        ) : (
          <p className="notice">
            Your role cannot search contacts. Ask a colleague with customer
            access to find or add this customer.
          </p>
        )}
        {canSearch && found?.hasMore && (
          <p className="muted">
            Showing the first 50 matches. Search by name or phone to narrow the
            list.
          </p>
        )}
        {canSearch && !matches.length && (
          <div className="care-form">
            <Empty title="No contact matches">
              {term
                ? `No contact in this branch matches “${term}”. `
                : "This branch has no contacts yet. "}
              Add the person below if they are new.
            </Empty>
            <ActionForm action={addIntakeCustomer}>
              <Field label="New contact name">
                <input name="name" maxLength={120} required />
              </Field>
              <Field label="New contact phone number">
                <input
                  name="phone"
                  type="tel"
                  maxLength={35}
                  defaultValue={/\d{3}/.test(term) ? term : ""}
                  required
                />
              </Field>
              <Submit secondary>Add contact to this branch</Submit>
            </ActionForm>
          </div>
        )}
      </section>
      {!!matches.length &&
        (types.items.length ? (
          <ActionForm
            action={intake.bind(null, randomUUID())}
            className="form care-form"
            afterReceipt={afterReceipt}
          >
            <IntakeFields>
              <SelectField
                label="Customer"
                name="customerId"
                options={options}
              />
              <SelectField
                label="Service type"
                name="serviceTypeId"
                options={types.items}
              />
              <details className="care-disclosure">
                <summary>Custom specification</summary>
                <div className="two">
                  {[
                    ["style", "Style"],
                    ["hairType", "Hair type"],
                    ["length", "Length"],
                    ["texture", "Texture"],
                    ["color", "Colour"],
                    ["cap", "Cap preference"],
                    ["lace", "Lace preference"],
                  ].map(([key, l]) => (
                    <Field key={key} label={l}>
                      <input name={key} maxLength={80} />
                    </Field>
                  ))}
                </div>
              </details>
            </IntakeFields>
          </ActionForm>
        ) : (
          <Empty title="No active services">
            Add or reactivate a service under{" "}
            <Link href="/services/types">Service types and prices</Link> before
            recording intake.
          </Empty>
        ))}
    </div>
  );
}
