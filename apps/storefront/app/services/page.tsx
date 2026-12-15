import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Empty, Field, Heading, Money } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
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
      <Heading eyebrow="Human Hair Centre / Services" title="The service desk">
        Tell us about your piece or share a custom specification for the team to
        assess.
      </Heading>
      <div className="split">
        <section className="panel stack">
          <h2>Make a request</h2>
          {items.length && branches.length ? (
            <ActionForm action={requestService.bind(null, randomUUID())}>
              <div className="two">
                <Field label="Service">
                  <select name="type" required defaultValue="">
                    <option value="" disabled>
                      Choose a service
                    </option>
                    {items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Branch">
                  <select name="branch" required>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="What do you have in mind?">
                <textarea name="description" maxLength={1500} required />
              </Field>
              <details>
                <summary>Custom wig specification</summary>
                <p className="muted">
                  For a custom request, describe at least one preference.
                </p>
                <div className="two">
                  {[
                    ["style", "Style"],
                    ["hairType", "Hair type"],
                    ["length", "Length"],
                    ["texture", "Texture"],
                    ["color", "Colour"],
                    ["cap", "Cap preference"],
                    ["lace", "Lace preference"],
                  ].map(([key, label]) => (
                    <Field key={key} label={label}>
                      <input name={key} maxLength={80} />
                    </Field>
                  ))}
                </div>
              </details>
              <div className="two">
                <Field label="Full name">
                  <input
                    name="name"
                    autoComplete="name"
                    maxLength={120}
                    required
                  />
                </Field>
                <Field label="Phone number">
                  <input
                    type="tel"
                    name="phone"
                    autoComplete="tel"
                    maxLength={35}
                    required
                  />
                </Field>
              </div>
              <Submit>Submit service request</Submit>
            </ActionForm>
          ) : (
            <Empty title="Requests aren’t open">
              No service and branch combination is available right now.
            </Empty>
          )}
        </section>
        <aside className="stack">
          <div className="panel stack">
            <p className="eyebrow">Existing job</p>
            <h2>Have an intake receipt?</h2>
            <p>
              Use the job number and private code from your receipt to check
              your job, review a quote and record a decision.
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
