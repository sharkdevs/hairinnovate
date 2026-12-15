import { Field, Heading, Money, statusLabel, localDate } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { api, capability, problem, segment } from "@/lib/api";
import { closeJob, lookupJob, reviewQuote } from "@/lib/service-actions";
const specificationLabels: [string, string][] = [
  ["style", "Style"],
  ["hairType", "Hair type"],
  ["length", "Length"],
  ["texture", "Texture"],
  ["color", "Colour"],
  ["cap", "Cap preference"],
  ["lace", "Lace preference"],
];
const specificationRows = (spec: Record<string, string> | null) =>
  specificationLabels
    .filter(([key]) => spec?.[key])
    .map(([key, label]): [string, string] => [label, spec![key]!]);
type Quote = {
  id: string;
  revision: number;
  scope: string;
  currency: string;
  total: string;
  deposit: string;
  dueAt: string | null;
  specification: Record<string, string> | null;
  lines: { description: string; unitPrice: string; quantity: number }[];
  approval: { decision: string } | null;
};
type Job = {
  jobNumber: string;
  status: string;
  itemDescription: string;
  currency: string;
  amountPaid: string;
  dueAt: string | null;
  quotes: Quote[];
};
export default async function JobUpdates() {
  const c = await capability("job");
  let job: Job | undefined,
    error = "";
  if (c)
    try {
      job = await api<Job>(`service-jobs/${segment(c.id)}`, "GET", undefined, {
        "X-Service-Token": c.token,
      });
    } catch (e) {
      error = problem(e);
    }
  return (
    <>
      <Heading eyebrow="Service desk / Private receipt" title="Service updates">
        Open your job card to see progress and review any quote.
      </Heading>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {!job ? (
        <ActionForm action={lookupJob} className="form panel max-w-xl">
          <Field label="Job number or job ID from receipt">
            <input
              name="id"
              required
              maxLength={100}
              autoComplete="off"
              placeholder="JOB-…"
            />
          </Field>
          <Field label="Private service code">
            <input
              type="password"
              autoComplete="off"
              name="code"
              maxLength={512}
              required
            />
          </Field>
          <Submit>Open job card</Submit>
        </ActionForm>
      ) : (
        <div className="stack">
          <section className="panel stack">
            <p className="eyebrow">{job.jobNumber}</p>
            <h2>{job.itemDescription}</h2>
            <p className="pill">{statusLabel(job.status)}</p>
            <p>
              Recorded payment:{" "}
              <Money amount={job.amountPaid} currency={job.currency} />
            </p>
            {job.dueAt && <p>Due: {localDate(job.dueAt)} (Nairobi)</p>}
          </section>
          {job.quotes.map((q, i) => (
            <section className="panel stack" key={q.id}>
              <p className="eyebrow">
                {i === 0 ? "Current quote" : "Previous quote"}
              </p>
              <h2>Revision {q.revision}</h2>
              <p>{q.scope}</p>
              {specificationRows(q.specification).map(([k, v]) => (
                <p key={k}>
                  {k}: {v}
                </p>
              ))}
              {q.lines.map((l, n) => (
                <p key={n}>
                  {l.quantity} × {l.description} ·{" "}
                  <Money amount={l.unitPrice} currency={q.currency} /> per unit
                </p>
              ))}
              <dl className="summary">
                <div>
                  <dt>Total</dt>
                  <dd>
                    <Money amount={q.total} currency={q.currency} />
                  </dd>
                </div>
                <div>
                  <dt>Deposit</dt>
                  <dd>
                    <Money amount={q.deposit} currency={q.currency} />
                  </dd>
                </div>
              </dl>
              {q.dueAt && (
                <p>Proposed completion: {localDate(q.dueAt)} (Nairobi)</p>
              )}
              {q.approval ? (
                <p>Decision: {statusLabel(q.approval.decision)}</p>
              ) : i === 0 && job.status === "AWAITING_CUSTOMER_APPROVAL" ? (
                <ActionForm
                  action={reviewQuote.bind(null, job.jobNumber, q.id)}
                >
                  <Field label="Your decision">
                    <select name="decision" required defaultValue="">
                      <option value="" disabled>
                        Choose a decision
                      </option>
                      <option value="APPROVED">Approve quote</option>
                      <option value="DECLINED">Decline quote</option>
                    </select>
                  </Field>
                  <label className="check">
                    <input type="checkbox" name="confirm" required />I have
                    reviewed this revision and confirm my decision.
                  </label>
                  <Submit>Record decision</Submit>
                </ActionForm>
              ) : null}
            </section>
          ))}
          <ActionForm action={closeJob.bind(null, job.jobNumber)}>
            <Submit secondary>Close job on this device</Submit>
          </ActionForm>
        </div>
      )}
    </>
  );
}
