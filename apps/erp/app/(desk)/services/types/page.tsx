import Link from "next/link";
import { Empty, Field, Heading, Money, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm } from "@/lib/api";
import type { Paged, ServiceType } from "@/lib/jobs";
import { readQueue, type Params } from "@/lib/queue";
import { Pager } from "@/components/queue-controls";
import { Lozenge } from "@/components/care";
import {
  editServiceType,
  newServiceType,
  setServiceActive,
} from "@/lib/service-actions";

const keys = { q: "q", status: "status", offset: "offset" };
export default async function ServiceTypes({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requirePerm("services.manage"),
    params = await searchParams,
    { offset } = readQueue(params, keys, "ALL", ["ALL"]),
    canPrice = has(user, "prices.edit");
  const types = await call<Paged<ServiceType>>(
    `admin/service-types?limit=50&offset=${offset}`,
  );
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
          <h2>Services offered</h2>
        </div>
        {types.items.length ? (
          <div className="care-rows care-rows--types">
            <div className="care-cols" aria-hidden="true">
              <span>Service</span>
              <span>Kind</span>
              <span className="care-end">Indicative price</span>
              <span className="care-end">Status</span>
            </div>
            {types.items.map((t) => (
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
        ) : (
          <Empty title="No service types">
            Add a service type so customers can request it.
          </Empty>
        )}
        <Pager
          path="/services/types"
          params={params}
          keys={keys}
          page={types}
          noun="services"
        />
      </div>
    </div>
  );
}
