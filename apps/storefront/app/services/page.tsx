import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Empty, Heading } from "@hair/ui";
import {
  NeedChooser,
  RequestGuide,
  ServiceChoice,
} from "@/components/service-choice";
import { ServiceRequestForm } from "@/components/service-request-form";
import { api } from "@/lib/api";
import { requestService } from "@/lib/service-actions";
import {
  findNeed,
  needs,
  serviceForNeed,
  type ServiceOffer,
} from "@/lib/service-needs";

type Types = {
  items: (ServiceOffer & {
    indicativePrice: string | null;
    currency: string;
  })[];
  branches: { id: string; name: string }[];
};

export const metadata = { title: "Services" };

// The job statuses a customer sees in Service updates, in order.
const lifecycle = [
  {
    title: "Request",
    body: "Send the form below. You get a request reference that starts REQ-. It is not a booking.",
  },
  {
    title: "Intake",
    body: "Staff record the piece at intake and give you a receipt with a job number (JOB-…) and a private service code.",
  },
  {
    title: "Assessment and quote",
    body: "A technician assesses it. When work needs your agreement, the quote appears in Service updates for you to approve or decline.",
  },
  {
    title: "Work and quality check",
    body: "Approved work goes ahead, then the piece is checked before it is released.",
  },
  {
    title: "Ready to collect",
    body: "Service updates shows when the piece is ready for collection from the branch.",
  },
];

const generalDescribe = [
  "The piece, or the result you want, in a sentence or two.",
  "Anything to check first, such as the fit, its condition or a date you need it by.",
  "No real personal details: this pilot records test requests only.",
];

export default async function Services({
  searchParams,
}: {
  searchParams: Promise<{ need?: string | string[] }>;
}) {
  const [offered, query] = await Promise.all([
    api<Types>("service-types").catch(() => null),
    searchParams,
  ]);
  const { items, branches } = offered ?? { items: [], branches: [] };
  const open = items.length > 0 && branches.length > 0;
  // Only needs with a matching offered service are shown, so every choice leads to a working request.
  const choices = open
    ? needs.flatMap((need) => {
        const service = serviceForNeed(need, items);
        return service ? [{ need, service }] : [];
      })
    : [];
  const asked = findNeed(query.need);
  const chosen = choices.find((c) => c.need.id === asked?.id);
  return (
    <ServiceChoice
      offers={choices.map(({ need, service }) => ({
        need: need.id,
        service: {
          id: service.id,
          name: service.name,
          indicativePrice: service.indicativePrice,
          currency: service.currency,
        },
      }))}
      initialNeed={chosen?.need.id ?? null}
    >
      <div className="services-page">
        <div className="services-intro">
          <Heading title="Hair services">
            Ask the team to assess a wig or piece you own, or share a custom wig
            specification. Choose what you need, see what to tell the team and
            how quotes work, then send a request.
          </Heading>
          <aside className="job-check" aria-labelledby="job-check-title">
            <h2 id="job-check-title">Already handed over a piece?</h2>
            <p>
              Use the job number and private code from your intake receipt to
              follow the work, review a quote and record your decision.
            </p>
            <Link className="button" href="/services/status">
              Check a job
            </Link>
            <p className="job-check-note">
              A request reference (REQ-…) is not a job number. The job number
              and private code are issued only when staff record intake.
            </p>
          </aside>
        </div>

        {choices.length > 0 && (
          <section className="service-needs" aria-labelledby="needs-title">
            <figure className="service-photo">
              <img
                src="/photos/sections/services.webp"
                width={1200}
                height={800}
                alt="Illustrative photo: a stylist shaping a wig on a block; not a member of staff or a real job"
                loading="lazy"
              />
            </figure>
            <div className="need-chooser">
              <h2 id="needs-title">What do you need?</h2>
              <p>
                Pick the closest match. It selects the service in the request
                and shows what to describe.
              </p>
              <NeedChooser />
              <p className="muted">
                Something else? Choose a service in the request and describe it
                in your own words.
              </p>
            </div>
          </section>
        )}

        <section
          className="service-lifecycle"
          aria-labelledby="lifecycle-title"
        >
          <h2 id="lifecycle-title">What happens after you ask</h2>
          <ol className="lifecycle">
            {lifecycle.map((step) => (
              <li key={step.title}>
                <strong>{step.title}</strong>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
          <p className="muted">
            Indicative prices, where shown, are a guide. When a quote is needed,
            the one issued after assessment is what you approve or decline.
          </p>
        </section>

        <section
          id="request"
          className="service-request"
          aria-labelledby="request-title"
        >
          <div className="request-guide">
            <h2 id="request-title">Make a request</h2>
            <RequestGuide general={generalDescribe} types={items} />
          </div>
          <div className="request-form">
            {open ? (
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
                  initial={chosen ? { type: chosen.service.id } : undefined}
                />
              </>
            ) : !offered ? (
              <div className="empty">
                <strong>Services couldn’t be loaded</strong>
                <p>
                  We can’t show the services or branches at the moment.{" "}
                  <a href="/services#request">Try again</a>. If you’ve already
                  handed over a piece, you can still{" "}
                  <Link href="/services/status">check a job</Link>.
                </p>
              </div>
            ) : (
              <Empty title="Requests aren’t open">
                No service and branch combination is available right now. You
                can still <Link href="/services/status">check a job</Link> or{" "}
                <Link href="/contact">contact the team</Link>.
              </Empty>
            )}
          </div>
        </section>
      </div>
    </ServiceChoice>
  );
}
