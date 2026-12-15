import Link from "next/link";
import { Empty, Heading, Field, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, type List } from "@/lib/api";
import type { RequestRow, Job, Service } from "@/lib/jobs";
import { newServiceType } from "@/lib/service-actions";
import { JobList } from "@/components/job-list";
export default async function Services() {
  const user = await requirePerm("services.manage");
  const [requests, jobs, types] = await Promise.all([
    call<List<RequestRow>>("admin/service-requests"),
    call<List<Job>>("admin/service-jobs"),
    call<List<Service>>("service-types"),
  ]);
  return (
    <>
      <Heading eyebrow="Service desk / Branch workspace" title="Service desk">
        Review requests, record intake and follow each piece through the
        workshop.
      </Heading>
      <div className="stack">
        <div>
          <Link className="button" href="/services/intake">
            Walk-in intake
          </Link>
        </div>
        <section className="panel stack">
          <h2>Service requests</h2>
          {!requests.items.length && (
            <Empty title="No requests yet">
              Customer requests for this branch appear here.
            </Empty>
          )}
          {requests.items.map((r) => (
            <article className="record" key={r.id}>
              <div>
                <h3>
                  {r.reference} · {r.name}
                </h3>
                <p>
                  {types.items.find((t) => t.id === r.serviceTypeId)?.name} ·{" "}
                  {r.description}
                </p>
                <p className="muted">
                  {r.phone} · {statusLabel(r.status)}
                </p>
                {Object.entries(r.specification ?? {}).map(([k, v]) => (
                  <small key={k}>
                    {k}: {v} ·{" "}
                  </small>
                ))}
              </div>
              {r.status === "REQUESTED" && (
                <Link
                  className="button secondary"
                  href={`/services/intake?request=${encodeURIComponent(r.id)}`}
                >
                  Record intake
                </Link>
              )}
            </article>
          ))}
        </section>
        <JobList jobs={jobs.items} />
        <details className="panel">
          <summary>Service types</summary>
          {types.items.map((t) => (
            <p key={t.id}>
              {t.name} · {statusLabel(t.kind)}
            </p>
          ))}
          <ActionForm action={newServiceType}>
            <Field label="Service name">
              <input name="name" maxLength={100} required />
            </Field>
            <Field label="Kind">
              <select name="kind">
                <option value="SERVICE">Service</option>
                <option value="CUSTOM">Custom</option>
              </select>
            </Field>
            {has(user, "prices.edit") && (
              <Field label="Indicative price (KES, optional)">
                <input type="number" step=".01" min={0} name="price" />
              </Field>
            )}
            <Submit>Add service type</Submit>
          </ActionForm>
        </details>
      </div>
    </>
  );
}
