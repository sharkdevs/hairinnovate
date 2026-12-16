import Link from "next/link";
import { notFound } from "next/navigation";
import type { CounterReceipt } from "@hair/contracts/counter";
import { Money, localDate } from "@hair/ui";
import { call, requirePerm, seg, StaffError } from "@/lib/api";
import { BrandMark, Icon } from "@/components/sales-ui";
import { PrintReceipt } from "./print-receipt";
import "./receipt.css";

export const metadata = {
  title: { absolute: "Hair Innovate | Customer receipt" },
};

async function readReceipt(id: string) {
  await requirePerm("orders.read");
  try {
    return await call<CounterReceipt>(`admin/orders/${seg(id)}/receipt`);
  } catch (error) {
    if (error instanceof StaffError && [400, 404].includes(error.status))
      notFound();
    throw error;
  }
}

function Totals({
  rows,
  currency,
  strong,
}: {
  rows: Record<string, string>;
  currency: string;
  strong: string;
}) {
  return (
    <dl className="sx-statement">
      {Object.entries(rows).map(([label, amount]) => (
        <div key={label} data-strong={label === strong ? "true" : undefined}>
          <dt>{label}</dt>
          <dd>
            <Money amount={amount} currency={currency} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default async function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { original, current } = await readReceipt(id);
  const { currency } = original;
  return (
    <main
      id="main"
      tabIndex={-1}
      className="sx receipt-page shell workspace stack"
    >
      <div className="actions">
        <Link className="sx-back" href={`/orders/${seg(id)}`} prefetch={false}>
          <Icon name="back" size={17} />
          Back to order
        </Link>
        <PrintReceipt />
      </div>
      <div className="sx-receipt-grid">
        <article
          className="original-receipt sx-receipt"
          aria-labelledby="receipt-title"
        >
          <header className="sx-receipt-head">
            <div className="sx-receipt-brand">
              <BrandMark height={44} />
              <p className="sx-receipt-name">Hair Innovate · Test sale</p>
            </div>
            <h1 id="receipt-title">Customer receipt</h1>
            <p className="sx-receipt-number">
              <strong>{original.receiptNumber}</strong>
            </p>
            <p>Order {original.orderNumber}</p>
            <time dateTime={original.issuedAt}>
              Issued {localDate(original.issuedAt)} (Nairobi)
            </time>
          </header>
          <ul aria-label="Items purchased" className="sx-receipt-lines">
            {original.items.map((item) => (
              <li className="sx-receipt-line" key={item.sku}>
                <div>
                  <strong>{item.name ?? "Item details not recorded"}</strong>
                  {Object.entries(item.attributes).map(([key, value]) => (
                    <span key={key}>
                      {" "}
                      · {key}: {value}
                    </span>
                  ))}
                  <p>SKU: {item.sku}</p>
                  <p>
                    {item.quantity} ×{" "}
                    <Money amount={item.unitPrice} currency={currency} />
                  </p>
                </div>
                <strong>
                  <Money amount={item.lineTotal} currency={currency} />
                </strong>
              </li>
            ))}
          </ul>
          <Totals
            currency={currency}
            strong="Total"
            rows={{
              Subtotal: original.subtotal,
              Discount: original.discount,
              Total: original.total,
              "Initial tender": original.amountPaid,
              "Balance at issue": original.balance,
            }}
          />
        </article>
        <section className="sx-panel stack" aria-labelledby="since-issue">
          <h2 id="since-issue">Since issue</h2>
          <p className="sx-note">
            Only the original receipt prints. See the order for payment and
            refund history.
          </p>
          <Totals
            currency={currency}
            strong="Current balance"
            rows={{
              "Later payments": current.laterPayments,
              "Approved refunds": current.refunded,
              "Current balance": current.balance,
            }}
          />
        </section>
      </div>
    </main>
  );
}
