import Link from "next/link";
import { Empty, Heading, localDate, statusLabel } from "@hair/ui";
import { call, requirePerm } from "@/lib/api";
import { specificationRows } from "@/lib/specification";
import type { RequestRow, Job, Paged } from "@/lib/jobs";
import { queueQuery, readFocus, readQueue, type Params } from "@/lib/queue";
import { JobList } from "@/components/job-list";
import { Pager, QueueControls } from "@/components/queue-controls";

const requestKeys = { q: "rq", status: "rs", offset: "ro" };
const jobKeys = { q: "jq", status: "js", offset: "jo" };
const focusKey = "jf";
const focusOptions = [
  { value: "", label: "Any due date" },
  { value: "today", label: "Due today" },
  { value: "overdue", label: "Overdue" },
  { value: "unassigned", label: "Unassigned" },
];
const requestStatuses = [
  { value: "REQUESTED", label: "Awaiting intake" },
  { value: "RECEIVED", label: "Received as a job" },
  { value: "ALL", label: "All requests" },
];
const jobStatuses = [
  { value: "OPEN", label: "Open jobs" },
  { value: "ALL", label: "All jobs" },
  ...[
    "RECEIVED",
    "ASSESSMENT",
    "AWAITING_CUSTOMER_APPROVAL",
    "APPROVED",
    "IN_PROGRESS",
    "QUALITY_CHECK",
    "READY_FOR_COLLECTION",
    "ON_HOLD",
    "COMPLETED",
    "CANCELLED",
  ].map((value) => ({ value, label: statusLabel(value) })),
];
export default async function Services({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await requirePerm("services.manage");
  const params = await searchParams;
  const rq = readQueue(
    params,
    requestKeys,
    "REQUESTED",
    requestStatuses.map((s) => s.value),
  );
  const jq = readQueue(
    params,
    jobKeys,
    "OPEN",
    jobStatuses.map((s) => s.value),
  );
  const focus = readFocus(
    params,
    focusKey,
    focusOptions.map((o) => o.value),
  );
  const [requests, jobs] = await Promise.all([
    call<Paged<RequestRow>>(`admin/service-requests?${queueQuery(rq)}`),
    call<Paged<Job>>(`admin/service-jobs?${queueQuery(jq, focus)}`),
  ]);
  return (
    <>
      <Heading eyebrow="Service desk / Branch workspace" title="Service desk">
        Review requests, record intake and follow each piece through the
        workshop.
      </Heading>
      <div className="stack">
        <div className="actions">
          <Link className="button" href="/services/intake">
            Walk-in intake
          </Link>
          <Link className="button secondary" href="/services/types">
            Service types and prices
          </Link>
        </div>
        <section className="panel stack">
          <h2>Service requests</h2>
          <QueueControls
            path="/services"
            params={params}
            keys={requestKeys}
            state={rq}
            statuses={requestStatuses}
            label="Find service requests"
            searchLabel="Reference, name or phone"
          />
          {!requests.items.length && (
            <Empty
              title={
                rq.q || rq.status !== "REQUESTED"
                  ? "No matching requests"
                  : "No requests yet"
              }
            >
              {rq.q || rq.status !== "REQUESTED"
                ? "Change the search or status filter to see other requests."
                : "Customer requests for this branch appear here."}
            </Empty>
          )}
          {requests.items.map((r) => (
            <article className="record" key={r.id}>
              <div>
                <h3>
                  {r.reference} · {r.name}
                </h3>
                <p>
                  {r.serviceType.name}
                  {r.serviceType.active ? "" : " (retired service)"} ·{" "}
                  {r.description}
                </p>
                <p className="muted">
                  {r.phone} · {statusLabel(r.status)} · Requested{" "}
                  {localDate(r.createdAt)} (Nairobi)
                </p>
                {specificationRows(r.specification).map(
                  ({ key, label, value }) => (
                    <small key={key}>
                      {label}: {value} ·{" "}
                    </small>
                  ),
                )}
              </div>
              {r.status === "REQUESTED" ? (
                <Link
                  className="button secondary"
                  href={`/services/intake?request=${encodeURIComponent(r.id)}`}
                >
                  Record intake
                </Link>
              ) : (
                r.job && (
                  <Link
                    className="button secondary"
                    href={`/services/jobs/${encodeURIComponent(r.job.id)}`}
                  >
                    Open {r.job.jobNumber}
                  </Link>
                )
              )}
            </article>
          ))}
          <Pager
            path="/services"
            params={params}
            keys={requestKeys}
            page={requests}
            noun="requests"
          />
        </section>
        <JobList
          jobs={jobs.items}
          filtered={jq.q !== "" || jq.status !== "OPEN" || focus !== ""}
          controls={
            <QueueControls
              path="/services"
              params={params}
              keys={jobKeys}
              state={jq}
              statuses={jobStatuses}
              label="Find job cards"
              searchLabel="Job number, item, customer name or phone"
              focus={{ key: focusKey, value: focus, options: focusOptions }}
            />
          }
          pager={
            <Pager
              path="/services"
              params={params}
              keys={jobKeys}
              page={jobs}
              noun="jobs"
            />
          }
        />
      </div>
    </>
  );
}
