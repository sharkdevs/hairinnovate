import { Field, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { randomUUID } from "node:crypto";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, requirePerm, seg, type List } from "@/lib/api";
import type { Job } from "@/lib/jobs";
import { updateJob } from "@/lib/service-actions";
import { QuoteFields, type QuoteStart } from "./quote-lines";
import { SelectField, stockOptions, type Option } from "./stock-fields";
import { changedSpecification, specificationRows } from "@/lib/specification";

export async function JobDetail({
  id,
  work = false,
}: {
  id: string;
  work?: boolean;
}) {
  const u = await requirePerm(work ? "services.work" : "services.manage"),
    j = await call<Job>(
      `${work ? "admin/work/jobs" : "admin/service-jobs"}/${seg(id)}`,
    );
  const [staff, stock] = await Promise.all([
    !work
      ? call<List<Option>>("admin/service-assignees?limit=100")
      : Promise.resolve({ items: [] } as List<Option>),
    !work && j.status === "IN_PROGRESS"
      ? stockOptions(u)
      : Promise.resolve({ variants: [], locations: [] }),
  ]);
  const materials =
    work && j.status === "IN_PROGRESS"
      ? await call<
          List<{
            variantId: string;
            sku: string;
            locationId: string;
            name: string;
          }>
        >(`admin/work/jobs/${seg(id)}/material-options`)
      : null;
  const closed = ["CANCELLED", "COMPLETED"].includes(j.status);
  const heldFrom = j.history?.find((h) => h.toStatus === "ON_HOLD")?.fromStatus;
  const stages: Record<string, string[]> = {
    RECEIVED: ["ASSESSMENT"],
    APPROVED: ["IN_PROGRESS"],
    IN_PROGRESS: ["QUALITY_CHECK"],
    ON_HOLD: heldFrom ? [heldFrom] : [],
  };
  const choices = [
    ...(stages[j.status] ?? []),
    ...(!closed && !work
      ? ["CANCELLED", ...(j.status !== "ON_HOLD" ? ["ON_HOLD"] : [])]
      : []),
  ];
  const action = (op: Parameters<typeof updateJob>[2]) =>
    updateJob.bind(null, id, work, op, randomUUID());
  // A revision starts from the latest one; the specification is offered for custom work or any job that has one.
  const latest = j.quotes?.[0];
  const current = latest?.specification ?? j.specification ?? null;
  const start: QuoteStart = {
    basedOn: latest?.revision ?? 0,
    scope: latest?.scope ?? "",
    lines: (latest?.lines ?? []).map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
    })),
    deposit:
      latest?.deposit && Number(latest.deposit) > 0 ? latest.deposit : "",
    currentDue:
      (latest?.dueAt ?? j.dueAt)
        ? localDate((latest?.dueAt ?? j.dueAt)!)
        : null,
    specification:
      ["CUSTOM", "CUSTOM_WIG"].includes(j.serviceType?.kind ?? "") ||
      Object.keys(current ?? {}).length
        ? { ...current }
        : null,
  };
  return (
    <>
      <Heading
        title={j.jobNumber}
        eyebrow={work ? "Workshop / Assigned job" : "Service desk / Job card"}
      >
        {j.itemDescription}
      </Heading>
      <div className="split">
        <div className="stack">
          <section className="panel stack">
            <p className="pill">{statusLabel(j.status)}</p>
            <h2>Job details</h2>
            <dl className="summary">
              {Object.entries({
                Customer: j.customer
                  ? [j.customer.name, j.customer.phone]
                      .filter(Boolean)
                      .join(" · ")
                  : undefined,
                Service: j.serviceType?.name,
                Condition: j.conditionOnIntake,
                Instructions: j.instructions,
                "Expected collector": j.collectorName,
                Due: j.dueAt ? `${localDate(j.dueAt)} (Nairobi)` : "Not set",
                // The workshop can only open jobs assigned to the signed-in technician, and its card carries no assignee.
                Assignment: work
                  ? "Assigned to you"
                  : (j.assignee?.name ??
                    staff.items.find((a) => a.id === j.assignedTo)?.name ??
                    (j.assignedTo ? "Assigned staff member" : "Unassigned")),
              })
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              {j.amountPaid != null && j.currency && (
                <div>
                  <dt>Recorded payments</dt>
                  <dd>
                    <Money amount={j.amountPaid} currency={j.currency} />
                  </dd>
                </div>
              )}
              {j.approvedTotal != null && j.currency && (
                <div>
                  <dt>Approved total</dt>
                  <dd>
                    <Money amount={j.approvedTotal} currency={j.currency} />
                  </dd>
                </div>
              )}
            </dl>
            {j.items?.map((i) => (
              <p key={i.id}>
                {i.description}
                {i.accessories.length
                  ? ` · Accessories: ${i.accessories.join(", ")}`
                  : ""}
              </p>
            ))}
            {specificationRows(j.specification).map((r) => (
              <p key={r.key}>
                {r.label}: {r.value}
              </p>
            ))}
          </section>
          {work && !j.quotes?.length && !closed && (
            <section className="panel stack">
              <h2>Work instructions</h2>
              <p>
                No approved revision is current. The approved scope and
                specification appear here once the customer approves the latest
                quote; do not start or continue work until then.
              </p>
            </section>
          )}
          {!!j.quotes?.length && (
            <section className="panel stack">
              <h2>{work ? "Approved work instructions" : "Quotes"}</h2>
              {j.quotes.map((q, i) => {
                const changed = changedSpecification(
                  q.specification,
                  j.quotes?.[i + 1]?.specification,
                );
                return (
                  <div className="stack" key={q.id ?? i}>
                    <h3>
                      {q.revision ? `Revision ${q.revision}` : "Work scope"}
                    </h3>
                    <p>{q.scope}</p>
                    {specificationRows(q.specification).map((r) => (
                      <small key={r.key}>
                        {r.label}: {r.value}
                      </small>
                    ))}
                    {!work && j.quotes?.[i + 1] && changed.length > 0 && (
                      <small>
                        Specification changed from revision{" "}
                        {j.quotes[i + 1]!.revision}: {changed.join(", ")}
                      </small>
                    )}
                    {!!q.lines?.length && q.currency && (
                      <div className="scroll-table">
                        <table>
                          <caption className="muted">
                            Lines for revision {q.revision}
                          </caption>
                          <thead>
                            <tr>
                              <th scope="col">Item</th>
                              <th scope="col">Quantity</th>
                              <th scope="col">Unit price</th>
                            </tr>
                          </thead>
                          <tbody>
                            {q.lines.map((l, n) => (
                              <tr key={n}>
                                <td>{l.description}</td>
                                <td>{l.quantity}</td>
                                <td>
                                  <Money
                                    amount={l.unitPrice}
                                    currency={q.currency!}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {q.total && q.currency && (
                      <dl className="summary">
                        <div>
                          <dt>Quote total</dt>
                          <dd>
                            <Money amount={q.total} currency={q.currency} />
                          </dd>
                        </div>
                        {q.deposit != null && (
                          <div>
                            <dt>Agreed deposit</dt>
                            <dd>
                              <Money amount={q.deposit} currency={q.currency} />
                            </dd>
                          </div>
                        )}
                        {q.dueAt && (
                          <div>
                            <dt>Proposed completion</dt>
                            <dd>{localDate(q.dueAt)} (Nairobi)</dd>
                          </div>
                        )}
                      </dl>
                    )}
                    <p>
                      {q.approval
                        ? statusLabel(q.approval.decision)
                        : work
                          ? "No approval recorded"
                          : i === 0
                            ? "Awaiting customer approval"
                            : "Replaced before a decision"}
                    </p>
                  </div>
                );
              })}
            </section>
          )}
          {!!j.history?.length && (
            <section className="panel stack">
              <h2>Status history</h2>
              {j.history.map((h) => (
                <div key={h.id}>
                  <strong>{statusLabel(h.toStatus)}</strong>
                  <p>{h.reason}</p>
                  <small>{localDate(h.createdAt)} (Nairobi)</small>
                </div>
              ))}
            </section>
          )}
          {!!j.custody?.length && (
            <details className="panel">
              <summary>Custody history</summary>
              {j.custody.map((h) => (
                <p key={h.id}>
                  {localDate(h.createdAt)} · {h.from} → {h.to} · {h.reason}
                </p>
              ))}
            </details>
          )}
          {!!j.materials?.length && (
            <details className="panel">
              <summary>Materials issued</summary>
              {j.materials.map((m) => (
                <p key={m.id}>
                  {m.quantity} × {m.variant?.sku ?? "Stock item"} ·{" "}
                  {m.reference}
                </p>
              ))}
            </details>
          )}
          {!!j.qualityChecks?.length && (
            <details className="panel">
              <summary>Quality checks</summary>
              {j.qualityChecks.map((q) => (
                <p key={q.id}>
                  {q.passed ? "Passed" : "Rework"}: {q.notes}
                </p>
              ))}
            </details>
          )}
          {!!j.appointments?.length && (
            <details className="panel">
              <summary>Appointments</summary>
              {j.appointments.map((a) => (
                <p key={a.id}>
                  {localDate(a.startsAt)} (Nairobi) · {a.purpose}
                </p>
              ))}
            </details>
          )}
        </div>
        {!closed && (
          <aside className="stack">
            <h2>Job actions</h2>
            {!!choices.length && (
              <details className="panel">
                <summary>Update work stage</summary>
                <ActionForm action={action("status")}>
                  <Field label="Next status">
                    <select name="status" defaultValue="" required>
                      <option disabled value="">
                        Choose a stage
                      </option>
                      {choices.map((s) => (
                        <option key={s} value={s}>
                          {statusLabel(s)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Reason (required for hold or cancellation)">
                    <input name="reason" maxLength={500} />
                  </Field>
                  <Submit>Update status</Submit>
                </ActionForm>
              </details>
            )}
            {!work && (
              <details className="panel">
                <summary>Assign technician</summary>
                <ActionForm action={action("assignments")}>
                  <SelectField
                    label="Staff member"
                    name="userId"
                    options={staff.items}
                  />
                  <Submit>Save assignment</Submit>
                </ActionForm>
              </details>
            )}
            {!work && !["RECEIVED", "ON_HOLD"].includes(j.status) && (
              <details className="panel">
                <summary>Issue a quote revision</summary>
                <ActionForm action={action("quotes")}>
                  <QuoteFields key={latest?.id ?? "first"} start={start} />
                  <p className="muted">
                    Any change to price, scope or specification needs a fresh
                    approval. The customer approves this revision using their
                    receipt.
                  </p>
                  <Submit>Issue quote</Submit>
                </ActionForm>
              </details>
            )}
            {j.status === "IN_PROGRESS" && (
              <details className="panel">
                <summary>Issue materials</summary>
                <ActionForm action={action("materials")}>
                  {materials ? (
                    <Field label="Material and stock location">
                      <select name="pair" required defaultValue="">
                        <option disabled value="">
                          Choose material and location
                        </option>
                        {materials.items.map((m) => (
                          <option
                            key={m.variantId + m.locationId}
                            value={`${m.variantId}:${m.locationId}`}
                          >
                            {m.sku} · {m.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : (
                    <>
                      <SelectField
                        label="Material variant"
                        name="variantId"
                        options={stock.variants}
                      />
                      <SelectField
                        label="Stock location"
                        name="locationId"
                        options={stock.locations}
                      />
                    </>
                  )}
                  <Field label="Units used">
                    <input name="quantity" type="number" min={1} required />
                  </Field>
                  <Field label="Issue reference">
                    <input name="reference" maxLength={80} required />
                  </Field>
                  <Submit>Post material movement</Submit>
                </ActionForm>
              </details>
            )}
            {j.status === "QUALITY_CHECK" && (
              <details className="panel">
                <summary>Record quality check</summary>
                <ActionForm action={action("quality-checks")}>
                  <Field label="Outcome">
                    <select name="outcome" defaultValue="" required>
                      <option value="" disabled>
                        Choose an outcome
                      </option>
                      <option value="PASS">Pass</option>
                      <option value="REWORK">Needs rework</option>
                    </select>
                  </Field>
                  <Field label="Inspection notes">
                    <textarea name="notes" maxLength={500} required />
                  </Field>
                  <Submit>Record check</Submit>
                </ActionForm>
              </details>
            )}
            {!work && j.approvedTotal != null && (
              <details className="panel">
                <summary>Record test settlement</summary>
                <ActionForm action={action("settlements")}>
                  <Field label="Amount (KES)">
                    <input
                      type="number"
                      step=".01"
                      min=".01"
                      name="amount"
                      required
                    />
                  </Field>
                  <Field label="Payment reference">
                    <input name="reference" maxLength={80} required />
                  </Field>
                  <label className="check">
                    <input type="checkbox" name="confirm" required />I confirm
                    this simulated offline settlement.
                  </label>
                  <Submit>Record test settlement</Submit>
                </ActionForm>
              </details>
            )}
            {!work && j.status === "READY_FOR_COLLECTION" && (
              <details className="panel">
                <summary>Verify and hand over</summary>
                <ActionForm action={action("handovers")}>
                  <Field label="Verified collector name">
                    <input name="collector" maxLength={120} required />
                  </Field>
                  <Field label="Customer’s private receipt code">
                    <input
                      type="password"
                      autoComplete="off"
                      name="receiptToken"
                      maxLength={100}
                      required
                    />
                  </Field>
                  <Field label="Collector acknowledgement">
                    <textarea name="ack" maxLength={300} required />
                  </Field>
                  <label className="check">
                    <input type="checkbox" name="confirm" required />I verified
                    the collector in person.
                  </label>
                  <Submit>Complete handover</Submit>
                </ActionForm>
              </details>
            )}
            {!work && (
              <details className="panel">
                <summary>Schedule appointment</summary>
                <ActionForm action={action("appointments")}>
                  <Field label="Appointment date and time (Nairobi)">
                    <input name="due" type="datetime-local" required />
                  </Field>
                  <Field label="Purpose">
                    <input name="purpose" maxLength={120} required />
                  </Field>
                  <Submit>Save appointment</Submit>
                </ActionForm>
              </details>
            )}
            {!work && j.custody?.[0] && (
              <details className="panel">
                <summary>Transfer custody</summary>
                <ActionForm action={action("custody")}>
                  <p>
                    Current holder:{" "}
                    {staff.items.find((s) => s.id === j.custody?.[0]?.to)
                      ?.name ?? j.custody[0].to}
                  </p>
                  <input type="hidden" name="from" value={j.custody[0].to} />
                  <SelectField
                    label="New custodian"
                    name="to"
                    options={staff.items}
                  />
                  <Field label="Transfer reason">
                    <input name="reason" maxLength={300} required />
                  </Field>
                  <Submit>Record custody transfer</Submit>
                </ActionForm>
              </details>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
