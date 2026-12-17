import Link from "next/link";
import { Empty, Field, Heading, Money, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm } from "@/lib/api";
import type { Paged, ServiceType } from "@/lib/jobs";
import { readQueue, type Params } from "@/lib/queue";
import { Pager, QueueControls } from "@/components/queue-controls";
import { Lozenge } from "@/components/care";
import {
  editServiceType,
  newServiceType,
  setServiceActive,
} from "@/lib/service-actions";

const keys = { q: "q", status: "status", offset: "offset" };
const serviceId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

// Describes what customers can see now, read from the same public listing the shop uses: an offered
// service is only on the form while it is among the listed services and a branch is active.
async function publicState(t: ServiceType) {
  if (!t.active)
    return "Retired: it is not on the public request form or walk-in intake. Existing requests and jobs keep it.";
  try {
    const listing = await call<{
      items: { id: string }[];
      branches: unknown[];
    }>("service-types", "GET", undefined, false);
    return listing.branches.length > 0 &&
      listing.items.some((i) => i.id === t.id)
      ? "Offered: customers can choose it on the public request form."
      : "Offered, but not on the public request form now. The form lists up to 200 offered services by name, and only while a branch is active.";
  } catch {
    return "Offered. The public request form could not be checked just now; reload this page to check it.";
  }
}

export default async function ServiceTypes({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requirePerm("services.manage"),
    params = await searchParams,
    state = readQueue(params, keys, "ALL", ["ALL"]),
    canPrice = has(user, "prices.edit");
  // After a change the actions open that exact service by id, because adding, renaming, retiring or
  // reactivating can move it to another page of the list or of a name search.
  const { service, ...listParams } = params;
  const selected = first(service);
  let types: Paged<ServiceType> | null = null,
    found: ServiceType | undefined,
    current: string | null = null;
  if (selected) {
    found = serviceId.test(selected)
      ? (
          await call<Paged<ServiceType>>(
            `admin/service-types?${new URLSearchParams({ id: selected, limit: "1" })}`,
          )
        ).items[0]
      : undefined;
    current = found ? await publicState(found) : null;
  } else {
    const query = new URLSearchParams({
      limit: "50",
      offset: String(state.offset),
    });
    if (state.q) query.set("q", state.q);
    types = await call<Paged<ServiceType>>(`admin/service-types?${query}`);
  }
  return (
    <div className="care">
      <Link className="care-back" href="/services">
        <span aria-hidden="true">‹</span>
        Back to the service desk
      </Link>
      <Heading eyebrow="Service desk / Configuration" title="Service types">
        Choose which services customers can request and the indicative price
        shown with each. The quote the customer approves sets the final price.
      </Heading>
      <details className="care-disclosure">
        <summary>Add a service type</summary>
        <ActionForm action={newServiceType}>
          <div className="two">
            <Field label="Service name">
              <input name="name" maxLength={100} required />
            </Field>
            <Field label="Kind">
              <select name="kind">
                <option value="SERVICE">Service</option>
                <option value="CUSTOM">Custom</option>
              </select>
            </Field>
          </div>
          {canPrice && (
            <Field label="Indicative price (KES, optional)">
              <input type="number" step=".01" min={0} name="price" />
            </Field>
          )}
          <Submit>Add service type</Submit>
        </ActionForm>
      </details>
      <div className="care-register">
        <div className="care-register-head">
          <h2>{selected ? "Selected service" : "Services offered"}</h2>
          {selected && (
            <Link className="care-link" href="/services/types">
              Back to all services
            </Link>
          )}
        </div>
        <QueueControls
          path="/services/types"
          params={listParams}
          keys={keys}
          state={state}
          label="Find service types"
          searchLabel="Name of the service"
        />
        {selected ? (
          found ? (
            rows([found])
          ) : (
            <Empty title="Service not found">
              This link does not match a service type. Go back to all services
              or search by name.
            </Empty>
          )
        ) : types?.items.length ? (
          rows(types.items)
        ) : state.q ? (
          <Empty title="No matching service types">
            No service name contains “{state.q}”. Clear the search to see every
            service, offered ones first.
          </Empty>
        ) : (
          <Empty title="No service types">
            Add a service type so customers can request it.
          </Empty>
        )}
        {types && (
          <Pager
            path="/services/types"
            params={listParams}
            keys={keys}
            page={types}
            noun="services"
          />
        )}
      </div>
    </div>
  );

  function rows(items: ServiceType[]) {
    return (
      <div className="care-rows care-rows--types">
        <div className="care-cols" aria-hidden="true">
          <span>Service</span>
          <span>Kind</span>
          <span className="care-end">Indicative price</span>
          <span className="care-end">Status</span>
        </div>
        {items.map((t) => (
          <section className="care-row" key={t.id}>
            <h3 className="care-lead">{t.name}</h3>
            <p className="care-cell">
              <span className="care-k">Kind </span>
              <span className="care-v">{statusLabel(t.kind)}</span>
            </p>
            <p className="care-cell care-end">
              <span className="care-k">Indicative price </span>
              <span className="care-v care-num">
                {t.indicativePrice ? (
                  <Money amount={t.indicativePrice} currency={t.currency} />
                ) : (
                  <span className="care-muted">No indicative price</span>
                )}
              </span>
            </p>
            <p className="care-cell care-end">
              <span className="care-k">Status </span>
              <Lozenge status={t.active ? "OFFERED" : "RETIRED"}>
                {t.active ? "Offered" : "Retired"}
              </Lozenge>
            </p>
            {current && t.id === found?.id && (
              <p role="status" className="notice care-row-notice">
                {current}
              </p>
            )}
            <div className="care-row-actions">
              <details className="care-inline">
                <summary>Edit {t.name}</summary>
                <ActionForm
                  action={editServiceType.bind(null, t.id, {
                    name: t.name,
                    price: t.indicativePrice,
                  })}
                >
                  <Field label="Service name">
                    <input
                      name="name"
                      defaultValue={t.name}
                      maxLength={100}
                      required
                    />
                  </Field>
                  {canPrice ? (
                    <Field label="Indicative price (KES). Leave blank for none">
                      <input
                        type="number"
                        step=".01"
                        min={0}
                        name="price"
                        defaultValue={t.indicativePrice ?? ""}
                      />
                    </Field>
                  ) : (
                    <p className="muted">
                      Changing the indicative price needs the price-edit
                      permission.
                    </p>
                  )}
                  <Submit>Save {t.name}</Submit>
                </ActionForm>
              </details>
              <ActionForm
                action={setServiceActive.bind(null, t.id, !t.active)}
                className="form care-toggle"
              >
                <p className="muted">
                  {t.active
                    ? "Retiring hides this service from new requests and walk-in intake. Existing requests and jobs keep it."
                    : "Reactivating lets customers request this service again."}
                </p>
                <Submit secondary>
                  {t.active ? `Retire ${t.name}` : `Reactivate ${t.name}`}
                </Submit>
              </ActionForm>
            </div>
          </section>
        ))}
      </div>
    );
  }
}
