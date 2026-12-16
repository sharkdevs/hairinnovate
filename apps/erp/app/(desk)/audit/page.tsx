import { Empty, Heading, localDate } from "@hair/ui";
import type { BranchAuditEvent } from "@hair/contracts";
import {
  AdminPager,
  AdminSearch,
  adminListState,
} from "@/components/administration-list";
import styles from "@/components/administration-list.module.css";
import { call, requirePerm } from "@/lib/api";
import { queueQuery, type Paged, type Params } from "@/lib/queue";
export default async function Audit({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await requirePerm("audit.read");
  const state = adminListState(await searchParams);
  const r = await call<Paged<BranchAuditEvent>>(
    `admin/audit?${queueQuery(state)}`,
  );
  return (
    <>
      <Heading eyebrow="Administration / History" title="Audit log">
        Latest recorded changes by branch staff. Times are shown in Nairobi.
      </Heading>
      <section className="panel stack">
        <h2 id="branch-events">Branch events</h2>
        <AdminSearch
          path="/audit"
          label="Search by staff name, action, record type or record ID"
          q={state.q}
        />
        {r.items.length ? (
          <div
            className={`scroll-table ${styles.events}`}
            tabIndex={0}
            role="region"
            aria-labelledby="branch-events"
          >
            <table aria-labelledby="branch-events">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Action</th>
                  <th scope="col">Record</th>
                  <th scope="col">Staff member</th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <time dateTime={e.createdAt}>
                        {localDate(e.createdAt)}
                      </time>
                    </td>
                    <td>
                      <span className={styles.action}>{e.action}</span>
                    </td>
                    <td>
                      {e.entityType} ·{" "}
                      <span className={styles.recordId}>{e.entityId}</span>
                    </td>
                    <td>{e.actor?.name ?? "Unknown staff member"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No audit events">
            {state.q
              ? "Try another staff name, action or record."
              : "Recorded staff changes will appear here."}
          </Empty>
        )}
        <AdminPager path="/audit" q={state.q} page={r} noun="audit events" />
      </section>
    </>
  );
}
