import Link from "next/link";
import { Empty, Field, Heading, Money, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm } from "@/lib/api";
import type { Paged, ServiceType } from "@/lib/jobs";
import { readQueue, type Params } from "@/lib/queue";
import { Pager } from "@/components/queue-controls";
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
    <>
      <Heading eyebrow="Service desk / Configuration" title="Service types">
        Choose which services customers can request and the indicative price
        shown with each. The quote the customer approves sets the final price.
      </Heading>
      <div className="stack">
        <div>
          <Link className="button secondary" href="/services">
            Back to the service desk
          </Link>
        </div>
        <details className="panel">
          <summary>Add a service type</summary>
          <ActionForm action={newServiceType}>
            <Field label="Service name">
              <input name="name" maxLength={100} required />
            </Field>
            <Field label="Kind">
              <select name="kind">
                <option value="SERVICE">Service</option>
                <option value="CUSTOM">Custom</option>
              </select>
            </Field>
            {canPrice && (
              <Field label="Indicative price (KES, optional)">
                <input type="number" step=".01" min={0} name="price" />
              </Field>
            )}
            <Submit>Add service type</Submit>
          </ActionForm>
        </details>
        {types.items.length ? (
          types.items.map((t) => (
            <section className="panel stack" key={t.id}>
              <div className="row between">
                <div>
                  <h2>{t.name}</h2>
                  <p className="muted">
                    {statusLabel(t.kind)} ·{" "}
                    {t.indicativePrice ? (
                      <>
                        Indicative price{" "}
                        <Money
                          amount={t.indicativePrice}
                          currency={t.currency}
                        />
                      </>
                    ) : (
                      "No indicative price"
                    )}
                  </p>
                </div>
                <span className="pill">{t.active ? "Offered" : "Retired"}</span>
              </div>
              <details>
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
              <ActionForm action={setServiceActive.bind(null, t.id, !t.active)}>
                <p className="muted">
                  {t.active
                    ? "Retiring hides this service from new requests and walk-in intake. Existing requests and jobs keep it."
                    : "Reactivating lets customers request this service again."}
                </p>
                <Submit secondary>
                  {t.active ? `Retire ${t.name}` : `Reactivate ${t.name}`}
                </Submit>
              </ActionForm>
            </section>
          ))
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
    </>
  );
}
