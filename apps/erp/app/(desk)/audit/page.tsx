import { Empty, Heading, localDate } from "@hair/ui";
import type { BranchAuditEvent } from "@hair/contracts";
import {
  AdminPager,
  AdminSearch,
  adminListState,
} from "@/components/administration-list";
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
        <h2>Branch events</h2>
        <AdminSearch
          path="/audit"
          label="Search by staff name, action, record type or record ID"
          q={state.q}
        />
        {r.items.length ? (
          <div className="scroll-table">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Record</th>
                  <th>Staff member</th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((e) => (
                  <tr key={e.id}>
                    <td>{localDate(e.createdAt)}</td>
                    <td>{e.action}</td>
                    <td>
                      {e.entityType} · {e.entityId}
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
