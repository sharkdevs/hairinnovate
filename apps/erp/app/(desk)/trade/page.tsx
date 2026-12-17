import Link from "next/link";
import { Empty, Field, Heading, Money, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm } from "@/lib/api";
import {
  SelectField,
  stockOptions,
  type Option,
} from "@/components/stock-fields";
import { Lozenge } from "@/components/care";
import { CustomerPicker } from "@/components/customer-picker";
import { Pager, QueueControls } from "@/components/queue-controls";
import { TradeLines } from "@/components/trade-lines";
import {
  queueQuery,
  readQueue,
  type Paged,
  type Params,
  type QueueState,
} from "@/lib/queue";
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
    variant: { sku: string; product: { name: string } };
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
  customer: { name: string; phone: string };
  priceList: { minimumUnits: number; priceList: { name: string } };
};
const accountKeys = { q: "aq", status: "as", offset: "ao" };
const listKeys = { q: "lq", status: "ls", offset: "lo" };
const baseKeys = { q: "bq", status: "bs", offset: "bo" };
// A save returns here with the exact record it created or changed, by id.
const savedKeys = ["bid", "lid", "aid"];
const uuidShape =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default async function Trade({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const u = await requirePerm("trade.manage"),
    params = await searchParams,
    accountState = readQueue(params, accountKeys, "ALL", ["ALL"]),
    listState = readQueue(params, listKeys, "ALL", ["ALL"]),
    baseState = readQueue(params, baseKeys, "ALL", ["ALL"]);
  const savedId = (key: string) => {
    const value = params[key];
    return typeof value === "string" && uuidShape.test(value)
      ? value
      : undefined;
  };
  const saved = {
    base: savedId("bid"),
    list: savedId("lid"),
    account: savedId("aid"),
  };
  // Searching, paging or clearing returns to the ordinary first page by name.
  const browse: Params = Object.fromEntries(
    Object.entries(params).filter(([key]) => !savedKeys.includes(key)),
  );
  const query = (id: string | undefined, state: QueueState) =>
    id ? `id=${id}` : queueQuery(state);
  const [base, lists, accounts, customers, { variants }] = await Promise.all([
    call<Paged<Base>>(
      `admin/trade/base-price-lists?${query(saved.base, baseState)}`,
    ),
    call<Paged<TradeList>>(
      `admin/trade/price-lists?${query(saved.list, listState)}`,
    ),
    call<Paged<Account>>(
      `admin/trade/accounts?${query(saved.account, accountState)}`,
    ),
    has(u, "customers.manage")
      ? call<Paged<Option & { phone: string }>>("admin/customers?limit=100")
      : Promise.resolve(null),
    stockOptions(u),
  ]);
  const gone = "The record you saved is no longer available to this branch.";
  const savedBase = base.items[0],
    savedList = lists.items[0],
    savedAccount = accounts.items[0];
  const notice = saved.base
    ? savedBase
      ? `Base list “${savedBase.name}” saved. Choose it under Branch price lists to set its minimum order.`
      : gone
    : saved.list
      ? savedList
        ? `“${savedList.priceList.name} · minimum ${savedList.minimumUnits}” is active for this branch. Choose it when you create a trade account.`
        : gone
      : saved.account
        ? savedAccount
          ? savedAccount.status === "PENDING"
            ? `Trade account “${savedAccount.businessName}” opened. Approve it below when ready.`
            : `Trade account “${savedAccount.businessName}” is now ${statusLabel(savedAccount.status)}.`
          : gone
        : null;
  return (
    <div className="care">
      <Heading eyebrow="Relationships / Wholesale" title="Trade accounts">
        Configure approved unit prices, order minimums and branch accounts.
        Credit is not offered.
      </Heading>
      {notice && (
        <p role="status" className="notice">
          {notice} <Link href="/trade">Show all trade records</Link>
        </p>
      )}
      <div className="care-split">
        <section className="care-register" aria-labelledby="accounts-title">
          <div className="care-register-head">
            <h2 id="accounts-title">Accounts</h2>
          </div>
          <QueueControls
            path="/trade"
            params={browse}
            keys={accountKeys}
            state={accountState}
            label="Find trade accounts"
            searchLabel="Search accounts by business or contact"
            submitLabel="Search accounts"
          />
          {!accounts.items.length && (
            <Empty
              title={
                accountState.q ? "No matching accounts" : "No trade accounts"
              }
            >
              {accountState.q
                ? "Check the business name, contact name or phone number."
                : "Create a price list and link a branch customer to start."}
            </Empty>
          )}
          {!!accounts.items.length && (
            <div className="care-accounts">
              {accounts.items.map((a) => (
                <details key={a.id}>
                  <summary>
                    <span>{a.businessName}</span>
                    <span className="care-sr"> · </span>
                    <Lozenge status={a.status} />
                  </summary>
                  <p>
                    {a.customer.name} · {a.customer.phone} ·{" "}
                    {a.priceList.priceList.name}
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
                      <input type="checkbox" name="confirm" required />I confirm
                      the change to this account’s access.
                    </label>
                    <Submit>Save account status</Submit>
                  </ActionForm>
                </details>
              ))}
            </div>
          )}
          <Pager
            path="/trade"
            params={browse}
            keys={accountKeys}
            page={accounts}
            noun="accounts"
          />
        </section>
        <aside className="care-side" aria-label="New trade account">
          <details className="care-disclosure">
            <summary>Create trade account</summary>
            <ActionForm action={tradeChange.bind(null, "account", "")}>
              {customers ? (
                <CustomerPicker
                  name="customerId"
                  label="Customer"
                  blankLabel="Choose…"
                  required
                  initial={customers.items}
                />
              ) : (
                <SelectField label="Customer" name="customerId" options={[]} />
              )}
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
              <p className="muted">
                {saved.list
                  ? "Shows only the branch price list you just saved. To choose another, use Show all trade records."
                  : "Shows the first page of branch price lists by name. To choose another, search for it under Branch price lists."}
              </p>
              <Submit>Create trade account</Submit>
            </ActionForm>
          </details>
        </aside>
      </div>
      <details className="care-disclosure">
        <summary>Branch price lists</summary>
        <div className="care-form">
          <QueueControls
            path="/trade"
            params={browse}
            keys={listKeys}
            state={listState}
            label="Find branch price lists"
            searchLabel="Search branch price lists by name"
            submitLabel="Search branch lists"
          />
          {!!lists.items.length && (
            <ul className="care-lines">
              {lists.items.map((l) => (
                <li key={l.id}>
                  {l.priceList.name} · minimum {l.minimumUnits} units
                </li>
              ))}
            </ul>
          )}
          {!lists.items.length && (
            <p>
              {listState.q
                ? "No branch price list matches that name."
                : "No branch price lists yet."}
            </p>
          )}
          <Pager
            path="/trade"
            params={browse}
            keys={listKeys}
            page={lists}
            noun="branch price lists"
          />
          <ActionForm action={tradeChange.bind(null, "list", "")}>
            <SelectField
              label="Base price list"
              name="listId"
              options={base.items}
            />
            <p className="muted">
              {saved.base
                ? "Shows only the base list you just saved. To choose another, use Show all trade records."
                : "Shows the first page of base lists by name. To choose another, search for it under Base prices."}
            </p>
            <Field label="Minimum units">
              <input name="minimum" type="number" min={1} required />
            </Field>
            <Submit>Assign branch price list</Submit>
          </ActionForm>
        </div>
      </details>
      <details className="care-disclosure">
        <summary>Base prices</summary>
        <div className="care-form">
          <QueueControls
            path="/trade"
            params={browse}
            keys={baseKeys}
            state={baseState}
            label="Find base price lists"
            searchLabel="Search base lists by name"
            submitLabel="Search base lists"
          />
          {base.items.map((b) => (
            <div className="care-pricelist" key={b.id}>
              <h3>{b.name}</h3>
              {!!b.items.length && (
                <div className="care-lines">
                  <div className="care-cols care-priced" aria-hidden="true">
                    <span>Product</span>
                    <span>SKU</span>
                    <span className="care-num">Unit price</span>
                    <span className="care-min">Minimum</span>
                  </div>
                  {b.items.map((i) => (
                    <p className="care-priced" key={i.variantId}>
                      <span>{i.variant.product.name}</span>
                      <span className="care-sr"> · </span>
                      <span className="care-sku">{i.variant.sku}</span>
                      <span className="care-sr"> · </span>
                      <span className="care-num">
                        <Money amount={i.price} currency={i.currency} />
                      </span>
                      <span className="care-sr"> · </span>
                      <span className="care-min">
                        minimum {i.minimumQuantity}
                      </span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))}
          {!base.items.length && (
            <p>
              {baseState.q
                ? "No base list matches that name."
                : "No base price lists yet."}
            </p>
          )}
          <Pager
            path="/trade"
            params={browse}
            keys={baseKeys}
            page={base}
            noun="base lists"
          />
          {has(u, "prices.edit") && (
            <ActionForm action={tradeChange.bind(null, "base", "")}>
              <Field label="List name">
                <input name="name" required maxLength={120} />
              </Field>
              <TradeLines initial={variants} />
              <Submit>Create base price list</Submit>
            </ActionForm>
          )}
        </div>
      </details>
    </div>
  );
}
