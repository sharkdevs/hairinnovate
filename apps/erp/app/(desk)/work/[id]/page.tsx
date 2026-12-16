import { JobDetail } from "@/components/job-detail";
export default async function WorkPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <JobDetail id={(await params).id} work />;
}
