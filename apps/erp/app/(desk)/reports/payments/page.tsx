import Link from "next/link";
import Form from "next/form";
import type {
  PaymentReview,
  ReviewedPayment,
} from "@hair/contracts/payment-review";
import { Field, Heading, Money, statusLabel } from "@hair/ui";
import { call, issue, requirePerm, StaffError, text } from "@/lib/api";
import {
  PaymentDetails,
  PaymentLookup,
  type LookupState,
} from "./payment-lookup";

async function requireReview() {
  await requirePerm("reports.read");
  await requirePerm("orders.read");
}

async function lookup(form: FormData): Promise<LookupState> {
  "use server";
  await requireReview();
  const reference = text(form, "reference", 80);
  const page = Number(form.get("page") ?? 1);
  if (!reference) return { error: "Enter a payment ID or provider reference." };
  try {
    const payment = await call<ReviewedPayment>(
      "admin/reports/payments/lookup",
      "POST",
      {
        reference,
        page,
      },
    );
    return { payment, page };
  } catch (e) {
    if (e instanceof StaffError && e.status === 404)
      return {
        error: "No matching payment in this branch. Check the full reference.",
      };
    return { error: issue(e) };
  }
}

async function closing(date: string, page: string) {
  try {
    return await call<PaymentReview>(
      `admin/reports/payments?${new URLSearchParams({ date, page })}`,
    );
  } catch (e) {
    if (e instanceof StaffError && e.status === 400) return null;
    throw e;
  }
}

export default async function Payments({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; page?: string }>;
}) {
  await requireReview();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
  }).format(new Date());
  const { date = today, page = "1" } = await searchParams;
  const report =
    /^\d{4}-\d{2}-\d{2}$/.test(date) && /^[1-9]\d{0,3}$/.test(page)
      ? await closing(date, page)
      : null;
  const href = (n: number) =>
    `/reports/payments?date=${date}&page=${n}#unsettled`;
  return (
    <>
      <Heading eyebrow="Management / Branch closing" title="Payment review">
        Check recorded cash and offline test payments. A screenshot is not proof
        of payment.
      </Heading>
      <div className="stack">
        <PaymentLookup action={lookup} />
        <section className="panel stack">
          <h2>Daily closing</h2>
          <p>
            Cash counts when recorded, test payments when confirmed, and refunds
            when approved.
            <Link href="/reports" className="quiet-link">
              {" "}
              Sales reports
            </Link>{" "}
            use the order date instead.
          </p>
          <Form className="actions" action="/reports/payments">
            <Field label="Business date (Nairobi)">
              <input
                type="date"
                name="date"
                required
                defaultValue={report?.date ?? today}
              />
            </Field>
            <button className="button">View closing</button>
          </Form>
          {!report ? (
            <p role="alert" className="notice error">
              Choose a valid business date to reload the review.
            </p>
          ) : report.rows.length ? (
            <div
              className="scroll-table"
              tabIndex={0}
              role="region"
              aria-label="Closing by method and currency"
            >
              <table className="report-table">
                <thead>
                  <tr>
                    {[
                      "Method",
                      "Payments",
                      "Captured",
                      "Approved refunds",
                      "Refunded",
                      "Net collected",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.currency + r.method}>
                      <th scope="row">
                        {statusLabel(r.method)} / {r.currency}
                      </th>
                      <td>{r.payments}</td>
                      <td>
                        <Money currency={r.currency} amount={r.captured} />
                      </td>
                      <td>{r.refunds}</td>
                      <td>
                        <Money currency={r.currency} amount={r.refunded} />
                      </td>
                      <td>
                        <Money currency={r.currency} amount={r.net} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No tenders or approved refunds on this date.</p>
          )}
        </section>
        {report && (
          <section
            className="panel stack"
            id="late-successes"
            aria-labelledby="late-successes-title"
          >
            <h2 id="late-successes-title">Late success exceptions</h2>
            <p>
              Signed test successes received on this date after their payment
              window expired. Each was rejected and is not in the closing above.
              Times are in Nairobi.
            </p>
            {report.lateSuccesses.map((p) => (
              <PaymentDetails payment={p} key={p.paymentId} />
            ))}
            {!report.lateSuccesses.length && (
              <p>No late success exceptions on this date.</p>
            )}
            {report.moreLateSuccesses && (
              <p className="notice">
                Showing the latest {report.lateSuccesses.length}. Find earlier
                exceptions by payment ID or provider reference.
              </p>
            )}
          </section>
        )}
        {report && (
          <section className="panel stack" id="unsettled">
            <h2>Unsettled payments</h2>
            <p>
              Latest attempt for each uncaptured test payment, across all dates.
              Search the payment ID for earlier attempts. Times are in Nairobi.
            </p>
            {report.unsettled.map((p) => (
              <PaymentDetails payment={p} key={p.paymentId} />
            ))}
            {!report.unsettled.length && (
              <p>No unsettled payments on this page.</p>
            )}
            <div className="actions">
              {Number(page) > 1 && (
                <Link href={href(Number(page) - 1)}>Previous payments</Link>
              )}
              {report.hasMore && (
                <Link href={href(Number(page) + 1)}>Next payments</Link>
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
