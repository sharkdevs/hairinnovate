import { Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, type List } from "@/lib/api";
import { intake } from "@/lib/service-actions";
import type { Service, RequestRow } from "@/lib/jobs";
import { SelectField, type Option } from "@/components/stock-fields";
export default async function Intake({
  searchParams,
}: {
  searchParams: Promise<{ request?: string }>;
}) {
  const u = await requirePerm("services.manage"),
    { request } = await searchParams;
  const [types, customers, reqs] = await Promise.all([
    call<List<Service>>("service-types"),
    !request && has(u, "customers.manage")
      ? call<List<Option>>("admin/customers")
      : Promise.resolve({ items: [] } as List<Option>),
    request
      ? call<List<RequestRow>>("admin/service-requests")
      : Promise.resolve({ items: [] } as List<RequestRow>),
  ]);
  const r = reqs.items.find((x) => x.id === request);
  return (
    <>
      <Heading eyebrow="Service desk / Custody" title="Record intake">
        Record the piece as received and give the private receipt to the
        customer.
      </Heading>
      <ActionForm action={intake} className="panel form">
        {request ? (
          <>
            <input name="requestId" type="hidden" value={request} />
            <Field label="Phone number verified with customer in person">
              <input
                type="tel"
                name="verifiedPhone"
                autoComplete="off"
                maxLength={35}
                required
              />
            </Field>
            <p className="callout">
              Request: {r?.reference ?? request}
              {r && ` · ${r.name} · ${r.description}`}
            </p>
          </>
        ) : (
          <>
            <div className="two">
              <SelectField
                label="Customer"
                name="customerId"
                options={customers.items}
              />
              <SelectField
                label="Service type"
                name="serviceTypeId"
                options={types.items}
              />
            </div>
            <details>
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
          </>
        )}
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
        <div className="two">
          <Field label="Expected collector name">
            <input name="collector" maxLength={120} required />
          </Field>
          <Field label="Due date and time (Nairobi, optional)">
            <input type="datetime-local" name="due" />
          </Field>
        </div>
        <Submit>Create job and issue receipt</Submit>
      </ActionForm>
    </>
  );
}
