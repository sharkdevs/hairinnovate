import Link from "next/link";
import { Suspense } from "react";
import { ServiceWorkload } from "@/components/service-workload";
import { call, has, me, StaffError, type Staff } from "@/lib/api";
import {
  BranchPerformance,
  DashboardHeading,
  LoadingSales,
} from "@/components/branch-performance";
import { dashboardDates } from "@/components/sales-metrics";
import styles from "@/components/dashboard.module.css";

const counters = [
  ["products", "Products"],
  ["orders", "Orders"],
  ["openJobs", "Open jobs"],
  ["locations", "Locations"],
] as const;

async function Operations({ user }: { user: Staff }) {
  type Counts = Record<(typeof counters)[number][0], number | null>;
  let data: Counts | undefined;
  try {
    data = await call<Counts>("admin/dashboard");
  } catch (error) {
    if (!(error instanceof StaffError)) throw error;
  }
  return (
    <section id="operations" className={styles.section}>
      <div className={styles.line}>
        <h2>At a glance</h2>
        <span className={styles.muted}>Current counts · All dates</span>
      </div>
      {data ? (
        <div className={styles.band}>
          {counters.map(([key, label]) =>
            data[key] == null ? null : (
              <div className={`stat ${styles.stat}`} key={key}>
                {label}
                <strong>{data[key]}</strong>
              </div>
            ),
          )}
        </div>
      ) : (
        <p role="alert">Branch counts are unavailable. Refresh to try again.</p>
      )}
      <div className={styles.actions}>
        {has(user, "sales.create") && (
          <Link href="/pos">Open point of sale</Link>
        )}
        {has(user, "catalogue.read") && (
          <Link href="/catalogue">Browse catalogue</Link>
        )}
        {has(user, "services.manage") ? (
          <Link href="/services">Open service desk</Link>
        ) : has(user, "services.work") ? (
          <Link href="/work">Open my job queue</Link>
        ) : null}
      </div>
    </section>
  );
}

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const user = await me();
  const reporting = has(user, "reports.read");
  const period = (await searchParams).period ?? "7";
  const dates = reporting ? dashboardDates(period) : null;
  return (
    <div className={styles.dashboard} id="overview">
      <DashboardHeading user={user} period={period} dates={dates} />
      {reporting && (
        <Suspense key={period} fallback={<LoadingSales />}>
          {dates ? (
            <BranchPerformance dates={dates} />
          ) : (
            <p role="alert" className={styles.notice}>
              Select a valid sales period.{" "}
              <Link href="/">Show the last 7 days</Link>
            </p>
          )}
        </Suspense>
      )}
      <Suspense fallback={<p role="status">Loading current counts…</p>}>
        <Operations user={user} />
      </Suspense>
      <Suspense fallback={<p role="status">Loading workload…</p>}>
        <ServiceWorkload />
      </Suspense>
    </div>
  );
}
