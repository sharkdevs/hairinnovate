import Link from "next/link";
import type { ReactNode } from "react";
import { Empty, localDate, statusLabel } from "@hair/ui";
import type { Job } from "@/lib/jobs";
export function JobList({
  jobs,
  work = false,
  filtered = false,
  controls,
  pager,
}: {
  jobs: Job[];
  work?: boolean;
  filtered?: boolean;
  controls?: ReactNode;
  pager?: ReactNode;
}) {
  return (
    <section className="panel stack">
      <h2>{work ? "Assigned to you" : "Job cards"}</h2>
      {controls}
      {jobs.length ? (
        jobs.map((j) => (
          <article className="record" key={j.id}>
            <div>
              <h3>
                <Link
                  href={`/${work ? "work" : "services/jobs"}/${encodeURIComponent(j.id)}`}
                >
                  {j.jobNumber}
                </Link>
              </h3>
              <p>{j.itemDescription}</p>
              <p className="muted">
                {[
                  j.serviceType?.name,
                  j.customer?.name,
                  !work &&
                    (j.assignee
                      ? `Technician: ${j.assignee.name}`
                      : "Unassigned"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {j.dueAt && (
                <p className="muted">Due {localDate(j.dueAt)} (Nairobi)</p>
              )}
            </div>
            <span className="pill">{statusLabel(j.status)}</span>
          </article>
        ))
      ) : (
        <Empty
          title={
            filtered
              ? "No matching jobs"
              : work
                ? "No assigned jobs"
                : "No job cards"
          }
        >
          {filtered
            ? "Change the search or status filter to see other jobs."
            : work
              ? "Assigned work will appear here."
              : "Record an intake to open a job."}
        </Empty>
      )}
      {pager}
    </section>
  );
}
