import { Empty, Field, Heading, Money, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, type List } from "@/lib/api";
import {
  SelectField,
  stockOptions,
  type Option,
} from "@/components/stock-fields";
import { tradeChange } from "@/lib/relationships-actions";
type Base = {
  id: string;
  name: string;
  currency: string;
  items: {
    variantId: string;
    price: string;
    minimumQuantity: number;
    currency: string;
  }[];
};
type TradeList = {
  id: string;
  priceListId: string;
  minimumUnits: number;
  active: boolean;
  priceList: { name: string; currency: string };
};
type Account = {
  id: string;
  customerId: string;
  businessName: string;
  status: string;
  priceListId: string;
};
export default async function Trade() {
  const u = await requirePerm("trade.manage");
  const [base, lists, accounts, customers, { variants }] = await Promise.all([
    call<List<Base>>("admin/trade/base-price-lists"),
    call<List<TradeList>>("admin/trade/price-lists"),
    call<List<Account>>("admin/trade/accounts"),
    has(u, "customers.manage")
      ? call<List<Option>>("admin/customers?limit=100")
      : Promise.resolve({ items: [] } as List<Option>),
    stockOptions(u),
  ]);
  return (
    <>
      <Heading eyebrow="Relationships / Wholesale" title="Trade accounts">
        Configure approved unit prices, order minimums and branch accounts.
        Credit is not offered.
      </Heading>
      <div className="stack">
        <section className="panel stack">
          <h2>Accounts</h2>
          {!accounts.items.length && (
            <Empty title="No trade accounts">
              Create a price list and link a branch customer to start.
            </Empty>
          )}
          {accounts.items.map((a) => (
            <details key={a.id}>
              <summary>
                {a.businessName} · {statusLabel(a.status)}
              </summary>
              <p>
                {customers.items.find((c) => c.id === a.customerId)?.name ??
                  a.customerId}{" "}
                ·{" "}
                {
                  lists.items.find((l) => l.id === a.priceListId)?.priceList
                    .name
                }
              </p>
              <ActionForm action={tradeChange.bind(null, "approval", a.id)}>
                <Field label="Account status">
                  <select name="status" defaultValue="" required>
                    <option disabled value="">
                      Choose…
                    </option>
                    <option value="APPROVED">Approved</option>
                    <option value="SUSPENDED">Suspended</option>
                  </select>
                </Field>
                <label className="check">
                  <input type="checkbox" name="confirm" required />I confirm the
                  change to this account’s access.
                </label>
                <Submit>Save account status</Submit>
              </ActionForm>
            </details>
          ))}
        </section>
        <details className="panel">
          <summary>Create trade account</summary>
          <ActionForm action={tradeChange.bind(null, "account", "")}>
            <SelectField
              label="Customer"
              name="customerId"
              options={customers.items}
            />
            <Field label="Business name">
              <input name="name" required maxLength={120} />
            </Field>
            <SelectField
              label="Branch price list"
              name="listId"
              options={lists.items
                .filter((l) => l.active)
                .map((l) => ({
                  id: l.id,
                  name: `${l.priceList.name} · minimum ${l.minimumUnits}`,
                }))}
            />
            <Submit>Create trade account</Submit>
          </ActionForm>
        </details>
        <details className="panel">
          <summary>Branch price lists</summary>
          <div className="stack">
            {lists.items.map((l) => (
              <p key={l.id}>
                {l.priceList.name} · minimum {l.minimumUnits} units
              </p>
            ))}
            <ActionForm action={tradeChange.bind(null, "list", "")}>
              <SelectField
                label="Base price list"
                name="listId"
                options={base.items}
              />
              <Field label="Minimum units">
                <input name="minimum" type="number" min={1} required />
              </Field>
              <Submit>Assign branch price list</Submit>
            </ActionForm>
          </div>
        </details>
        <details className="panel">
          <summary>Base prices</summary>
          <div className="stack">
            {base.items.map((b) => (
              <div key={b.id}>
                <h3>{b.name}</h3>
                {b.items.map((i) => (
                  <p key={i.variantId}>
                    {variants.find((v) => v.id === i.variantId)?.name ??
                      i.variantId}{" "}
                    · <Money amount={i.price} currency={i.currency} /> · minimum{" "}
                    {i.minimumQuantity}
                  </p>
                ))}
              </div>
            ))}
            {has(u, "prices.edit") && (
              <ActionForm action={tradeChange.bind(null, "base", "")}>
                <Field label="List name">
                  <input name="name" required maxLength={120} />
                </Field>
                <SelectField
                  label="Variant"
                  name="variantId"
                  options={variants}
                />
                <div className="two">
                  <Field label="Trade unit price (KES)">
                    <input
                      name="price"
                      type="number"
                      step=".01"
                      min=".01"
                      required
                    />
                  </Field>
                  <Field label="SKU minimum units">
                    <input name="minimum" type="number" min={1} required />
                  </Field>
                </div>
                <Submit>Create base price list</Submit>
              </ActionForm>
            )}
          </div>
        </details>
      </div>
    </>
  );
}
