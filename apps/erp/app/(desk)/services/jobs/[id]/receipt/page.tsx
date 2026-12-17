import Link from "next/link";
import { notFound } from "next/navigation";
import type { ServiceCollectionReceipt } from "@hair/contracts/service-collection";
import { Money, localDate } from "@hair/ui";
import { call, requirePerm, seg, StaffError } from "@/lib/api";
import { specificationRows } from "@/lib/specification";
import { PrintCollectionReceipt } from "./print-receipt";
import "@/components/care.css";

export const metadata = { title: "Collection receipt" };

// The API issues a receipt only for a completed handover of a fully settled job (409 otherwise).
async function readReceipt(id: string) {
  await requirePerm("services.manage");
  try {
    return await call<ServiceCollectionReceipt>(
      `admin/service-jobs/${seg(id)}/collection-receipt`,
    );
  } catch (error) {
    if (error instanceof StaffError && [400, 404].includes(error.status))
      notFound();
    if (error instanceof StaffError && error.status === 409) return null;
    throw error;
  }
}

export default async function CollectionReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const r = await readReceipt(id);
  const back = (
    <Link className="care-back" href={`/services/jobs/${seg(id)}`}>
      <span aria-hidden="true">‹</span>
      Back to the job card
    </Link>
  );
  if (!r)
    return (
      <div className="care care-receipt-page">
        {back}
        <section
          className="care-section care-alert"
          aria-labelledby="receipt-unavailable"
        >
          <h1 id="receipt-unavailable">No collection receipt yet</h1>
          <p>
            A collection receipt is available once the approved total is fully
            settled and the item has been handed over to the verified collector.
          </p>
        </section>
      </div>
    );
  const specification = specificationRows(r.quote.specification);
  return (
    <div className="care care-receipt-page">
      <div className="care-receipt-tools">
        {back}
        <PrintCollectionReceipt />
      </div>
      <article className="care-receipt" aria-labelledby="receipt-title">
        <header>
          <p className="care-receipt-brand">Hair Innovate · Test service</p>
          <h1 id="receipt-title">Collection receipt</h1>
          <p className="care-receipt-number">
            <strong>{r.jobNumber}</strong>
          </p>
          <p>{r.itemDescription}</p>
          <time dateTime={r.collectedAt}>
            Collected {localDate(r.collectedAt)} (Nairobi)
          </time>
        </header>
        <p className="care-receipt-note">
          Pilot test record. Any payments below are simulated test settlements;
          no money changed hands.
        </p>
        <section aria-labelledby="receipt-work">
          <h2 id="receipt-work">Approved work · Revision {r.quote.revision}</h2>
          <p>{r.quote.scope}</p>
          {!!specification.length && (
            <ul className="care-specs" aria-label="Approved specification">
              {specification.map((row) => (
                <li className="care-spec" key={row.key}>
                  {row.label}: {row.value}
                </li>
              ))}
            </ul>
          )}
          <p className="care-receipt-meta">
            Approved by the customer {localDate(r.quote.approvedAt)} (Nairobi)
          </p>
          <ul className="care-receipt-lines" aria-label="Approved quote lines">
            {r.quote.lines.map((line, n) => (
              <li key={n}>
                <div>
                  <strong>{line.description}</strong>
                  <p>
                    {line.quantity} ×{" "}
                    <Money amount={line.unitPrice} currency={r.currency} />
                  </p>
                </div>
                <strong>
                  <Money amount={line.lineTotal} currency={r.currency} />
                </strong>
              </li>
            ))}
          </ul>
        </section>
        <dl className="care-receipt-sum">
          {Object.entries({
            "Approved total": r.quote.total,
            Paid: r.paid,
            Balance: r.balance,
          }).map(([label, amount]) => (
            <div
              key={label}
              data-strong={label === "Approved total" || undefined}
            >
              <dt>{label}</dt>
              <dd>
                <Money amount={amount} currency={r.currency} />
              </dd>
            </div>
          ))}
        </dl>
        <section aria-labelledby="receipt-payments">
          <h2 id="receipt-payments">Test settlements</h2>
          {r.payments.length ? (
            <ul className="care-receipt-lines">
              {r.payments.map((payment, n) => (
                <li key={n}>
                  <time dateTime={payment.paidAt}>
                    {localDate(payment.paidAt)} (Nairobi)
                  </time>
                  <strong>
                    <Money amount={payment.amount} currency={r.currency} />
                  </strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="care-receipt-meta">
              No payment was due: the approved total was{" "}
              <Money amount={r.quote.total} currency={r.currency} />.
            </p>
          )}
          {r.paymentCount > r.payments.length && (
            <p className="care-receipt-meta">
              The first {r.payments.length} of {r.paymentCount} settlements are
              listed; Paid includes all of them.
            </p>
          )}
        </section>
        <section aria-labelledby="receipt-handover">
          <h2 id="receipt-handover">Handover</h2>
          <dl className="care-dl">
            <div>
              <dt>Collected by</dt>
              <dd>{r.collectedBy}</dd>
            </div>
            <div>
              <dt>Collected</dt>
              <dd>{localDate(r.collectedAt)} (Nairobi)</dd>
            </div>
          </dl>
        </section>
      </article>
    </div>
  );
}
