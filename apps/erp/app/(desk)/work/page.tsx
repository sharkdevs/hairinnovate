import { Heading } from "@hair/ui";
import { call, requirePerm, type List } from "@/lib/api";
import { JobList } from "@/components/job-list";
import type { Job } from "@/lib/jobs";
export default async function Work() {
  await requirePerm("services.work");
  const rows = await call<List<Job>>("admin/work/jobs");
  return (
    <>
      <Heading eyebrow="Workshop / Technician" title="My jobs">
        Your assigned work and quality checks.
      </Heading>
      <JobList jobs={rows.items} work />
    </>
  );
}
