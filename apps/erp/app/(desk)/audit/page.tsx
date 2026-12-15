import { Empty, Heading, localDate } from "@hair/ui";
import { call, requirePerm, type List } from "@/lib/api";
type Event = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actorId: string;
};
export default async function Audit() {
  await requirePerm("audit.read");
  const r = await call<List<Event>>("admin/audit");
  return (
    <>
      <Heading eyebrow="Administration / History" title="Audit log">
        Latest recorded changes by branch staff. Times are shown in Nairobi.
      </Heading>
      <section className="panel stack">
        <h2>Recent events</h2>
        {r.items.length ? (
          <div className="scroll-table">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Record</th>
                  <th>Staff ID</th>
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
                    <td>{e.actorId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No audit events">
            Recorded staff changes will appear here.
          </Empty>
        )}
      </section>
    </>
  );
}
