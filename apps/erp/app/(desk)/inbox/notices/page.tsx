import Link from "next/link";
import type { OfflineNoticeView } from "@hair/contracts";
import { Empty, Field, Heading, localDate, statusLabel } from "@hair/ui";
import { call, requirePerm, type List } from "@/lib/api";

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
    <>
      <Heading eyebrow="Relationships / Manual inbox" title="Offline notices">
        Review queued and failed notices for your branch. A receipt records an
        offline simulation; no customer message is sent.
      </Heading>
      <section className="panel stack">
        <h2>Delivery register</h2>
        <form className="actions" action="/inbox/notices">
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
          <button className="button">Filter notices</button>
        </form>
        {items.length ? (
          <div className="scroll-table">
            <table>
              <thead>
                <tr>
                  {[
                    "Notice",
                    "Created (Nairobi)",
                    "Status",
                    "Attempts",
                    "Outcome",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((n) => (
                  <tr key={n.id}>
                    <th scope="row">
                      {statusLabel(n.template)} · {n.channel}
                      <br />
                      <small>{n.id}</small>
                    </th>
                    <td>{localDate(n.createdAt)}</td>
                    <td>{statusLabel(n.status)}</td>
                    <td>{n.attempts}</td>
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
        <div className="actions">
          {offset > 0 && (
            <Link href={`/inbox/notices?${query(Math.max(0, offset - limit))}`}>
              Previous notices
            </Link>
          )}
          {items.length === limit && offset + limit <= 100000 && (
            <Link href={`/inbox/notices?${query(offset + limit)}`}>
              Next notices
            </Link>
          )}
        </div>
      </section>
    </>
  );
}
