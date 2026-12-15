import Link from "next/link";
import { Empty, localDate, statusLabel } from "@hair/ui";
import type { Job } from "@/lib/jobs";
export function JobList({
  jobs,
  work = false,
}: {
  jobs: Job[];
  work?: boolean;
}) {
  return (
    <section className="panel stack">
      <h2>{work ? "Assigned to you" : "Job cards"}</h2>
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
              {j.dueAt && (
                <p className="muted">Due {localDate(j.dueAt)} (Nairobi)</p>
              )}
            </div>
            <span className="pill">{statusLabel(j.status)}</span>
          </article>
        ))
      ) : (
        <Empty title={work ? "No assigned jobs" : "No job cards"}>
          {work
            ? "Assigned work will appear here."
            : "Record an intake to open a job."}
        </Empty>
      )}
    </section>
  );
}
