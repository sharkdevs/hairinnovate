import Link from "next/link";
import { ServiceWorkload } from "@/components/service-workload";
import { Heading } from "@hair/ui";
import { call, has, me } from "@/lib/api";
import { BranchPerformance } from "@/components/branch-performance";
export default async function Dashboard() {
  const user = await me();
  const data =
    await call<
      Record<"products" | "orders" | "openJobs" | "locations", number | null>
    >("admin/dashboard");
  return (
    <>
      <Heading eyebrow="Staff workspace / Overview" title="Dashboard">
        Welcome, {user.name}. Here’s the current operational picture.
      </Heading>
      <ServiceWorkload />
      <section className="stack">
        <h2>At a glance</h2>
        <div className="stats">
          {(
            [
              ["products", "Products"],
              ["orders", "Orders"],
              ["openJobs", "Open jobs"],
              ["locations", "Locations"],
            ] as const
          )
            .filter(([k]) => data[k] != null)
            .map(([k, label]) => (
              <div className="stat panel" key={k}>
                <span className="kicker">{label}</span>
                <strong>{data[k]}</strong>
              </div>
            ))}
        </div>
      </section>
      {has(user, "reports.read") && <BranchPerformance />}
      <div className="actions mt-6">
        {has(user, "sales.create") && (
          <Link className="button" href="/pos">
            Open point of sale
          </Link>
        )}
        {has(user, "catalogue.read") && (
          <Link className="button secondary" href="/catalogue">
            Browse catalogue
          </Link>
        )}
        {has(user, "services.manage") && (
          <Link className="button secondary" href="/services">
            Open service desk
          </Link>
        )}
      </div>
    </>
  );
}
