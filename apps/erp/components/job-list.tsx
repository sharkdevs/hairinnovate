import Link from "next/link";
import type { ReactNode } from "react";
import { Empty, localDate } from "@hair/ui";
import type { Job } from "@/lib/jobs";
import { Lozenge } from "./care";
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
    <section className="care-register" aria-labelledby="job-list-title">
      <div className="care-register-head">
        <h2 id="job-list-title">{work ? "Assigned to you" : "Job cards"}</h2>
      </div>
      {controls}
      {jobs.length ? (
        <div className={`care-rows care-rows--${work ? "work" : "jobs"}`}>
          <div className="care-cols" aria-hidden="true">
            <span>Job card</span>
            <span>Item</span>
            <span>Service</span>
            {!work && (
              <>
                <span>Customer</span>
                <span>Technician</span>
              </>
            )}
            <span>Due (Nairobi)</span>
            <span className="care-end">Stage</span>
          </div>
          {jobs.map((j) => (
            <article className="care-row" key={j.id}>
              <h3 className="care-lead">
                <Link
                  className="care-stretch"
                  href={`/${work ? "work" : "services/jobs"}/${encodeURIComponent(j.id)}`}
                >
                  {j.jobNumber}
                </Link>
              </h3>
              <p className="care-cell">
                <span className="care-k">Item </span>
                <span className="care-v">{j.itemDescription}</span>
              </p>
              <p className="care-cell">
                <span className="care-k">Service </span>
                <span className="care-v">{j.serviceType?.name ?? "—"}</span>
              </p>
              {!work && (
                <>
                  <p className="care-cell">
                    <span className="care-k">Customer </span>
                    <span className="care-v">{j.customer?.name ?? "—"}</span>
                  </p>
                  <p className="care-cell">
                    <span className="care-k">Technician </span>
                    <span
                      className={`care-v${j.assignee ? "" : " care-muted"}`}
                    >
                      {j.assignee ? j.assignee.name : "Unassigned"}
                    </span>
                  </p>
                </>
              )}
              <p className="care-cell">
                <span className="care-k">Due </span>
                {j.dueAt ? (
                  <span className="care-v care-num">
                    {localDate(j.dueAt)}{" "}
                    <span className="care-sub">(Nairobi)</span>
                  </span>
                ) : (
                  <span className="care-v care-muted">No due date</span>
                )}
              </p>
              <p className="care-cell care-end">
                <span className="care-k">Stage </span>
                <Lozenge status={j.status} />
              </p>
            </article>
          ))}
        </div>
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
