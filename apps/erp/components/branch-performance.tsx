import Link from "next/link";
import { Money, localDate, statusLabel } from "@hair/ui";
import { call } from "@/lib/api";

type Overview = {
  from: string;
  to: string;
  rows: {
    currency: string;
    channel: string;
    orderCount: number;
    gross: string;
    collected: string;
  }[];
  attribution: {
    kind: "LANDING" | "MANUAL";
    currency: string;
    source: string | null;
    campaign: string | null;
    orderCount: number;
  }[];
};

export async function BranchPerformance() {
  const data = await call<Overview>("admin/reports/overview");
  return (
    <section className="panel stack mt-6" aria-labelledby="performance">
      <p className="kicker">Branch performance · rolling 30 days</p>
      <h2 id="performance">Sales and collections</h2>
      <p>
        {localDate(data.from)} to {localDate(data.to)} (Nairobi). Based on order
        creation date; excludes pending and cancelled orders. Collections are
        captured tenders less approved refunds.
      </p>
      {data.rows.length ? (
        <div className="scroll-table">
          <table>
            <thead>
              <tr>
                <th>Sales channel</th>
                <th>Orders</th>
                <th>Gross sales</th>
                <th>Net collected</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={`${r.currency}-${r.channel}`}>
                  <th scope="row">{statusLabel(r.channel)}</th>
                  <td>{r.orderCount}</td>
                  <td>
                    <Money amount={r.gross} currency={r.currency} />
                  </td>
                  <td>
                    <Money amount={r.collected} currency={r.currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No accepted sales in this branch and period.</p>
      )}
      <h3>Where orders came from</h3>
      <p>
        The ten most frequent sources and campaigns per currency and contact
        type. An order can have one landing source and several manually linked
        enquiries. These counts overlap; they do not add sales or imply
        commission.
      </p>
      {data.attribution.length ? (
        <div className="scroll-table">
          <table>
            <thead>
              <tr>
                <th>Contact type</th>
                <th>Source</th>
                <th>Campaign</th>
                <th>Currency</th>
                <th>Distinct orders</th>
              </tr>
            </thead>
            <tbody>
              {data.attribution.map((r) => (
                <tr
                  key={JSON.stringify([
                    r.kind,
                    r.currency,
                    r.source,
                    r.campaign,
                  ])}
                >
                  <th scope="row">
                    {r.kind === "LANDING" ? "Shop landing" : "Manual enquiry"}
                  </th>
                  <td>{r.source ?? "Untagged"}</td>
                  <td>{r.campaign ?? "Not recorded"}</td>
                  <td>{r.currency}</td>
                  <td>{r.orderCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No landing or assisted order records for this period.</p>
      )}
      <Link className="quiet-link" href="/reports">
        Change reporting dates or inspect reconciliation
      </Link>
    </section>
  );
}
