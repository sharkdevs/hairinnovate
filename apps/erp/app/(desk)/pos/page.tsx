import { randomUUID } from "node:crypto";
import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import {
  call,
  has,
  requirePerm,
  type List,
  type Location,
  type Product,
} from "@/lib/api";
import { makeSale } from "@/lib/sale-actions";
import { PosItems } from "@/components/pos-items";
import { SelectField, type Option } from "@/components/stock-fields";
export default async function Pos({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const u = await requirePerm("sales.create"),
    { q = "" } = await searchParams;
  const [products, locations, customers] = await Promise.all([
    call<List<Product>>(
      `admin/products?pageSize=100&q=${encodeURIComponent(String(q).slice(0, 120))}`,
    ),
    call<List<Location>>("admin/locations"),
    has(u, "customers.manage")
      ? call<List<Option>>("admin/customers?limit=100")
      : Promise.resolve({ items: [] } as List<Option>),
  ]);
  const variants = products.items
    .filter((p) => p.published && !p.archived)
    .flatMap((p) =>
      p.variants
        .filter((v) => v.active !== false)
        .map((v) => ({
          id: v.id,
          name: p.name,
          sku: v.sku,
          price: v.price,
          currency: v.currency,
          available: v.available,
        })),
    );
  return (
    <>
      <Heading eyebrow="Branch sales / Register" title="Point of sale">
        Build a branch sale and record a test cash tender. A partial tender
        leaves a balance.
      </Heading>
      {(products.total ?? 0) > 100 || q ? (
        <form action="/pos" className="panel row">
          <Field label="Search full catalogue">
            <input name="q" defaultValue={q} maxLength={120} />
          </Field>
          <button className="button secondary">Find products</button>
        </form>
      ) : null}
      {!variants.length ? (
        <Empty title="No sellable options">
          Published variants are needed to open a sale.
        </Empty>
      ) : (
        <ActionForm action={makeSale.bind(null, randomUUID())} className="form">
          <div className="split">
            <section className="panel stack">
              <h2>Sale items</h2>
              <PosItems variants={variants} />
            </section>
            <section className="panel stack">
              <h2>Sale details</h2>
              <SelectField
                label="Stock location"
                name="location"
                options={locations.items}
              />
              <SelectField
                label="Customer (leave blank for guest)"
                name="customer"
                options={customers.items}
                optional
              />
              {has(u, "trade.manage") && (
                <Field label="Sale channel">
                  <select name="channel">
                    <option value="POS">Walk-in retail</option>
                    <option value="TRADE">Trade (approved account only)</option>
                  </select>
                </Field>
              )}
              {has(u, "discount.apply") && (
                <details>
                  <summary>Apply a discount</summary>
                  <Field label="Discount amount (KES)">
                    <input name="discount" type="number" min=".01" step=".01" />
                  </Field>
                  <Field label="Discount reason">
                    <input name="reason" maxLength={240} />
                  </Field>
                </details>
              )}
              <Field label="Cash tender amount (KES)">
                <input
                  name="paid"
                  type="number"
                  min=".01"
                  step=".01"
                  required
                />
              </Field>
              <label className="check">
                <input type="checkbox" name="confirm" required />I confirm the
                selected stock, customer and test cash tender.
              </label>
              <Submit>Record sale</Submit>
            </section>
          </div>
        </ActionForm>
      )}
    </>
  );
}
