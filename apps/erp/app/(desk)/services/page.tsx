import Link from "next/link";
import { Empty, Heading, localDate, statusLabel } from "@hair/ui";
import { call, requirePerm } from "@/lib/api";
import { specificationRows } from "@/lib/specification";
import type { RequestRow, Job, Paged } from "@/lib/jobs";
import { queueQuery, readFocus, readQueue, type Params } from "@/lib/queue";
import { Lozenge } from "@/components/care";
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
    <div className="care">
      <div className="care-top">
        <Heading eyebrow="Service desk / Branch workspace" title="Service desk">
          Review requests, record intake and follow each piece through the
          workshop.
        </Heading>
        <div className="care-toolbar">
          <Link className="button" href="/services/intake">
            Walk-in intake
          </Link>
          <Link className="button secondary" href="/services/types">
            Service types and prices
          </Link>
        </div>
      </div>
      <section className="care-register" aria-labelledby="requests-title">
        <div className="care-register-head">
          <h2 id="requests-title">Service requests</h2>
          <p className="care-count">Online requests for this branch</p>
        </div>
        <QueueControls
          path="/services"
          params={params}
          keys={requestKeys}
          state={rq}
          statuses={requestStatuses}
          label="Find service requests"
          searchLabel="Reference, name or phone"
        />
        {!requests.items.length ? (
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
        ) : (
          <div className="care-rows care-rows--requests">
            <div className="care-cols" aria-hidden="true">
              <span>Reference</span>
              <span>Customer</span>
              <span>Service and details</span>
              <span>Requested (Nairobi)</span>
              <span>Status</span>
              <span className="care-end">Next step</span>
            </div>
            {requests.items.map((r) => (
              <article className="care-row" key={r.id}>
                <h3 className="care-lead care-num">{r.reference}</h3>
                <p className="care-cell">
                  <span className="care-k">Customer </span>
                  <span className="care-v">
                    {r.name}{" "}
                    <span className="care-sub care-num">{r.phone}</span>
                  </span>
                </p>
                <div className="care-cell">
                  <span className="care-k">Service </span>
                  <div className="care-v">
                    <span>
                      {r.serviceType.name}
                      {r.serviceType.active ? "" : " (retired service)"}
                    </span>{" "}
                    <span className="care-sub">{r.description}</span>
                    {r.specification && (
                      <span className="care-specs">
                        {specificationRows(r.specification).map(
                          ({ key, label, value }) => (
                            <small className="care-spec" key={key}>
                              {label}: {value}
                              <span className="care-sr">; </span>
                            </small>
                          ),
                        )}
                      </span>
                    )}
                  </div>
                </div>
                <p className="care-cell">
                  <span className="care-k">Requested </span>
                  <span className="care-v care-num">
                    {localDate(r.createdAt)}{" "}
                    <span className="care-sub">(Nairobi)</span>
                  </span>
                </p>
                <p className="care-cell">
                  <span className="care-k">Status </span>
                  <Lozenge status={r.status} />
                </p>
                <div className="care-end">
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
                </div>
              </article>
            ))}
          </div>
        )}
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
  );
}
