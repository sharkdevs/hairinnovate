import { Heading } from "@hair/ui";
import { call, requirePerm } from "@/lib/api";
import { JobList } from "@/components/job-list";
import { Pager, QueueControls } from "@/components/queue-controls";
import type { Job, Paged } from "@/lib/jobs";
import { queueQuery, readQueue, type Params } from "@/lib/queue";

const keys = { q: "q", status: "status", offset: "offset" };
const statuses = [
  { value: "OPEN", label: "Open work" },
  { value: "ALL", label: "All assigned work" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "QUALITY_CHECK", label: "Quality check" },
  { value: "READY_FOR_COLLECTION", label: "Ready for collection" },
  { value: "COMPLETED", label: "Completed" },
];
export default async function Work({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await requirePerm("services.work");
  const params = await searchParams;
  const state = readQueue(
    params,
    keys,
    "OPEN",
    statuses.map((s) => s.value),
  );
  const rows = await call<Paged<Job>>(`admin/work/jobs?${queueQuery(state)}`);
  return (
    <>
      <Heading eyebrow="Workshop / Technician" title="My jobs">
        Your assigned work and quality checks.
      </Heading>
      <JobList
        jobs={rows.items}
        work
        filtered={state.q !== "" || state.status !== "OPEN"}
        controls={
          <QueueControls
            path="/work"
            params={params}
            keys={keys}
            state={state}
            statuses={statuses}
            label="Find assigned jobs"
            searchLabel="Job number or item"
          />
        }
        pager={
          <Pager
            path="/work"
            params={params}
            keys={keys}
            page={rows}
            noun="jobs"
          />
        }
      />
    </>
  );
}
