import Link from "next/link";
import type { OfflineNoticeView } from "@hair/contracts";
import { Empty, Field, Heading, localDate, statusLabel } from "@hair/ui";
import { call, requirePerm, type List } from "@/lib/api";
import { FilterIcon, Lozenge } from "@/components/care";

const states = ["QUEUED", "RETRY", "FAILED", "SUPPRESSED", "RECORDED_OFFLINE"];
export default async function Notices({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; offset?: string }>;
}) {
  await requirePerm("communications.manage");
  const q = await searchParams;
  const status = q.status && states.includes(q.status) ? q.status : "";
  const offset = Math.min(
    100000,
    Math.max(0, parseInt(q.offset ?? "", 10) || 0),
  );
  const limit = 30;
  const query = (n: number) =>
    `offset=${n}&limit=${limit}${status ? `&status=${status}` : ""}`;
  const { items } = await call<List<OfflineNoticeView>>(
    `admin/notifications?${query(offset)}`,
  );
  return (
    <div className="care">
      <Link className="care-back" href="/inbox">
        <span aria-hidden="true">‹</span>
        Back to the inbox
      </Link>
      <Heading eyebrow="Relationships / Manual inbox" title="Offline notices">
        Review queued and failed notices for your branch. A receipt records an
        offline simulation; no customer message is sent.
      </Heading>
      <section className="care-register" aria-labelledby="notices-title">
        <div className="care-register-head">
          <h2 id="notices-title">Delivery register</h2>
        </div>
        <form className="care-chips" action="/inbox/notices">
          <div className="care-chip" data-active={status ? true : undefined}>
            <FilterIcon />
            <Field label="Delivery status">
              <select name="status" defaultValue={status}>
                <option value="">All statuses</option>
                {states.map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <button className="button care-apply">Filter notices</button>
          {status && (
            <Link className="care-clear" href="/inbox/notices">
              Show all statuses <span aria-hidden="true">×</span>
            </Link>
          )}
        </form>
        {items.length ? (
          <div className="scroll-table care-table-wrap">
            <table className="care-table">
              <thead>
                <tr>
                  {[
                    "Notice",
                    "Created (Nairobi)",
                    "Status",
                    "Attempts",
                    "Outcome",
                  ].map((h) => (
                    <th
                      key={h}
                      scope="col"
                      className={h === "Attempts" ? "care-num" : undefined}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((n) => (
                  <tr key={n.id}>
                    <th scope="row">
                      {statusLabel(n.template)} · {n.channel}
                      <br />
                      <small className="care-sku">{n.id}</small>
                    </th>
                    <td className="care-num">{localDate(n.createdAt)}</td>
                    <td>
                      <Lozenge status={n.status} />
                    </td>
                    <td className="care-num">{n.attempts}</td>
                    <td>
                      {n.recordedAt
                        ? `Receipt recorded ${localDate(n.recordedAt)}`
                        : n.status === "RETRY" && n.nextAttemptAt
                          ? `Retry scheduled ${localDate(n.nextAttemptAt)}`
                          : n.status === "FAILED"
                            ? "Offline receipt failed. Automatic attempts stopped."
                            : n.reasonCode
                              ? statusLabel(n.reasonCode)
                              : "Awaiting worker"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No matching notices">
            No notices match this status in your branch.
          </Empty>
        )}
        {(offset > 0 || items.length === limit) && (
          <nav className="care-pager" aria-label="notices pages">
            <div className="care-pager-links">
              {offset > 0 && (
                <Link
                  className="care-page"
                  href={`/inbox/notices?${query(Math.max(0, offset - limit))}`}
                >
                  <span aria-hidden="true">‹</span>
                  Previous notices
                </Link>
              )}
              {items.length === limit && offset + limit <= 100000 && (
                <Link
                  className="care-page"
                  href={`/inbox/notices?${query(offset + limit)}`}
                >
                  Next notices
                  <span aria-hidden="true">›</span>
                </Link>
              )}
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}
