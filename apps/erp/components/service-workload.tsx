import Link from "next/link";
import { call, has, me } from "@/lib/api";

type Workload = {
  date: string;
  scope: "branch" | "assigned";
  dueToday: number;
  overdue: number;
  held: number;
  unassigned: number | null;
};

// Self-contained so any dashboard can render it with a single element. Managers see the branch; technicians
// only their own assigned work, from endpoints that enforce the same boundary.
export async function ServiceWorkload() {
  const user = await me();
  const manage = has(user, "services.manage");
  if (!manage && !has(user, "services.work")) return null;
  const links = manage
    ? { path: "/services", status: "js", focus: "jf" }
    : { path: "/work", status: "status", focus: "focus" };
  const href = (key: "status" | "focus", value: string) =>
    `${links.path}?${links[key]}=${value}`;

  let data: Workload;
  try {
    data = await call<Workload>(
      manage ? "admin/service-jobs/workload" : "admin/work/jobs/workload",
    );
  } catch {
    return (
      <section className="stack">
        <h2>Service workload</h2>
        <p className="muted">
          Service workload isn’t available right now. Open the job list to check
          due dates.
        </p>
      </section>
    );
  }
  const cards: { label: string; count: number; to: string }[] = [
    { label: "Due today", count: data.dueToday, to: href("focus", "today") },
    { label: "Overdue", count: data.overdue, to: href("focus", "overdue") },
    { label: "On hold", count: data.held, to: href("status", "ON_HOLD") },
    ...(data.unassigned == null
      ? []
      : [
          {
            label: "Unassigned",
            count: data.unassigned,
            to: href("focus", "unassigned"),
          },
        ]),
  ];
  const today = new Intl.DateTimeFormat("en-KE", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${data.date}T00:00:00Z`));
  return (
    <section className="stack">
      <h2>Service workload</h2>
      <p className="muted">
        {data.scope === "branch"
          ? "Open jobs in this branch"
          : "Your open jobs"}
        , checked against {today} (Nairobi). Overdue means due before today;
        jobs without a due date are not counted as overdue.
      </p>
      <div className="stats">
        {cards.map((card) => (
          <div className="stat panel" key={card.label}>
            <span className="kicker">{card.label}</span>
            <strong>{card.count}</strong>
            <Link href={card.to}>View {card.label.toLowerCase()} jobs</Link>
          </div>
        ))}
      </div>
    </section>
  );
}
