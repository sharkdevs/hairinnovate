import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Empty, Heading, Money } from "@hair/ui";
import { ServiceRequestForm } from "@/components/service-request-form";
import { api } from "@/lib/api";
import { requestService } from "@/lib/service-actions";
type Types = {
  items: {
    id: string;
    name: string;
    kind: string;
    indicativePrice: string | null;
    currency: string;
  }[];
  branches: { id: string; name: string }[];
};
export default async function Services() {
  const { items, branches } = await api<Types>("service-types");
  return (
    <>
      <Heading title="The service desk">
        Tell us about your piece or share a custom specification for the team to
        assess.
      </Heading>
      <div className="split">
        <section className="panel stack">
          <h2>Make a request</h2>
          {items.length && branches.length ? (
            <>
              <div id="service-pilot-notice" className="stack">
                <p className="notice">
                  Pilot test: use fictional details only. A test request is
                  recorded in the pilot only. It does not make a real booking,
                  dispatch anything or send a message to a branch.
                </p>
                <p className="muted">
                  <Link href="/guide#pilot">
                    Pilot data, returns &amp; terms
                  </Link>
                </p>
              </div>
              <ServiceRequestForm
                action={requestService}
                initialKey={randomUUID()}
                types={items}
                branches={branches}
              />
            </>
          ) : (
            <Empty title="Requests aren’t open">
              No service and branch combination is available right now.
            </Empty>
          )}
        </section>
        <aside className="stack">
          <figure className="page-photo photo-wide">
            <img
              src="/photos/sections/services.webp"
              width={1200}
              height={800}
              alt="Illustrative photo: a stylist shaping a wig on a block; not a member of staff or a real job"
              loading="lazy"
            />
          </figure>
          <div className="panel stack">
            <h2>Have an intake receipt?</h2>
            <p>
              Use the job number and private code from your receipt to check
              your job, review a quote and record a decision.
            </p>
            <p className="muted">
              A request reference (REQ-…) is not a job number. The job number
              and private code are issued only when staff record intake.
            </p>
            <Link className="button secondary" href="/services/status">
              Open service updates
            </Link>
          </div>
          {!!items.length && (
            <div className="panel stack">
              <h2>Available services</h2>
              {items.map((i) => (
                <div key={i.id}>
                  <strong>{i.name}</strong>
                  {i.indicativePrice != null && (
                    <p>
                      Indicative price:{" "}
                      <Money amount={i.indicativePrice} currency={i.currency} />
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
