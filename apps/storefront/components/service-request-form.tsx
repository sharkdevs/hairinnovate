"use client";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Money } from "@hair/ui";
import { Submit } from "@hair/ui/forms";
import {
  customKinds,
  preferenceFields,
  serviceFieldOrder,
  type ServiceErrors,
  type ServiceField,
  type ServiceRequestState,
  type ServiceValues,
} from "@/lib/service-request";
import type { ServiceOffer } from "@/lib/service-needs";
import { useServiceChoice } from "./service-choice";

type Action = (
  state: ServiceRequestState,
  form: FormData,
) => Promise<ServiceRequestState>;
type Offer = ServiceOffer;

const fieldId = (k: ServiceField) =>
  `service-${k === "preferences" ? "style" : k}`;

function describe(k: ServiceField, errors: ServiceErrors, hint?: boolean) {
  const ids = [
    hint && `service-${k}-hint`,
    errors[k] && `service-${k}-error`,
  ].filter(Boolean);
  return {
    id: fieldId(k),
    "aria-invalid": errors[k] ? true : undefined,
    "aria-describedby": ids.length ? ids.join(" ") : undefined,
  } as const;
}

function Labelled({
  k,
  label,
  errors,
  hint,
  children,
}: {
  k: ServiceField;
  label: string;
  errors: ServiceErrors;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={fieldId(k)}>{label}</label>
      {hint && (
        <p id={`service-${k}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {errors[k] && (
        <p id={`service-${k}-error`} className="field-error">
          {errors[k]}
        </p>
      )}
      {children}
    </div>
  );
}

function RequestForm({
  action,
  requestKey,
  types,
  branches,
  initial,
  focusFirst,
  onNew,
}: {
  action: Action;
  requestKey: string;
  types: Offer[];
  branches: { id: string; name: string }[];
  initial?: ServiceValues;
  focusFirst: boolean;
  onNew: (
    key: string,
    outcome: { reference?: string; values?: ServiceValues },
  ) => void;
}) {
  const [state, dispatch] = useActionState(action, {});
  const errors = state.errors ?? {},
    values = state.values ?? initial ?? {};
  const custom = (id?: string) =>
    customKinds.includes(types.find((t) => t.id === id)?.kind ?? "");
  // With a shared choice the need links, guidance and this field stay in step; alone it is local.
  const shared = useServiceChoice();
  const [own, setOwn] = useState(values.type ?? "");
  const chosen = shared ? shared.chosen : own;
  const offer = types.find((t) => t.id === chosen);
  const [specOpen, setSpecOpen] = useState(
    () =>
      custom(values.type) || preferenceFields.some(([k]) => values[k]?.trim()),
  );
  const customChosen = custom(chosen);
  const spec = useRef<HTMLDetailsElement>(null),
    wasCustom = useRef(false);
  useEffect(() => {
    if (customChosen === wasCustom.current) return;
    wasCustom.current = customChosen;
    if (customChosen) return setSpecOpen(true);
    // Leaving a custom service closes an untouched specification; entries and errors keep it open.
    const typed = [...(spec.current?.querySelectorAll("input") ?? [])].some(
      (input) => input.value.trim(),
    );
    const e = state.errors ?? {};
    if (!typed && !e.preferences && !preferenceFields.some(([k]) => e[k]))
      setSpecOpen(false);
  }, [customChosen, state.errors]);
  const summary = useRef<HTMLDivElement>(null),
    done = useRef<HTMLDivElement>(null),
    first = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (focusFirst) first.current?.focus();
  }, [focusFirst]);
  useEffect(() => {
    if (state.reference) done.current?.focus();
    else if (state.error) {
      const e = state.errors ?? {},
        v = state.values ?? {};
      if (e.preferences || preferenceFields.some(([k]) => e[k] || v[k]?.trim()))
        setSpecOpen(true);
      summary.current?.focus();
    }
  }, [state]);

  if (state.reference)
    return (
      <div className="stack">
        <div role="status" className="notice" tabIndex={-1} ref={done}>
          <p>
            Request received. Save your reference:{" "}
            <strong>{state.reference}</strong>.
          </p>
          <p>
            This test request is recorded in the pilot only. It does not make a
            real booking, dispatch anything or send a message to a branch, so
            there is no need to contact or visit one.
          </p>
          <p>
            Keep this reference for the pilot intake rehearsal: give the pilot
            operator the reference and the phone number you entered, and they
            record intake. It is a request reference, not a job number or
            private service code. Those are issued only when intake is recorded.
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={() => onNew(state.nextKey!, { reference: state.reference })}
        >
          Start a new request
        </button>
      </div>
    );

  const listed = serviceFieldOrder.filter((k) => errors[k]);
  return (
    <form
      key={state.attempt ?? 0}
      action={dispatch}
      className="form"
      noValidate
    >
      <input type="hidden" name="requestKey" value={requestKey} />
      {state.error && (
        <div
          role="alert"
          className="notice error error-summary"
          tabIndex={-1}
          ref={summary}
        >
          <p>{state.error}</p>
          {listed.length > 0 && (
            <ul>
              {listed.map((k) => (
                <li key={k}>
                  <a
                    href={`#${fieldId(k)}`}
                    onClick={(e) => {
                      const target = document.getElementById(fieldId(k));
                      if (!target) return;
                      e.preventDefault();
                      const details = target.closest("details");
                      if (details && !details.open) {
                        details.open = true;
                        setSpecOpen(true);
                      }
                      target.focus();
                      target.scrollIntoView({ block: "center" });
                    }}
                  >
                    {errors[k]}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {state.conflict && state.nextKey && (
            <button
              type="button"
              className="button secondary"
              onClick={() => onNew(state.nextKey!, { values })}
            >
              Send these details as a new request
            </button>
          )}
        </div>
      )}
      <div className="two">
        <Labelled k="type" label="Service" errors={errors}>
          <select
            ref={first}
            name="type"
            required
            value={chosen}
            onChange={(e) =>
              shared ? shared.choose(e.target.value) : setOwn(e.target.value)
            }
            {...describe("type", errors, true)}
          >
            <option value="" disabled>
              Choose a service
            </option>
            {types.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
          {/* Polite updates without a status role: the request receipt stays the page's only status. */}
          <p id="service-type-hint" className="field-hint" aria-live="polite">
            {!offer ? (
              "Each service is assessed before any work is agreed."
            ) : offer.indicativePrice != null && offer.currency ? (
              <>
                Indicative price:{" "}
                <Money
                  amount={offer.indicativePrice}
                  currency={offer.currency}
                />
                . Any quote after assessment is yours to approve or decline.
              </>
            ) : (
              "No indicative price for this service; you receive a quote after assessment."
            )}
          </p>
        </Labelled>
        <Labelled k="branch" label="Branch" errors={errors}>
          <select
            name="branch"
            required
            defaultValue={values.branch || undefined}
            {...describe("branch", errors)}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Labelled>
      </div>
      <Labelled
        k="description"
        label="What do you have in mind?"
        errors={errors}
        hint="Describe an example piece. Leave out real personal details."
      >
        <textarea
          name="description"
          maxLength={1500}
          required
          defaultValue={values.description}
          {...describe("description", errors, true)}
        />
      </Labelled>
      <details
        ref={spec}
        open={specOpen}
        onToggle={(e) => setSpecOpen(e.currentTarget.open)}
      >
        <summary>Custom wig specification</summary>
        <p id="service-preferences-hint" className="muted">
          For a custom request, describe at least one preference.
        </p>
        {errors.preferences && (
          <p id="service-preferences-error" className="field-error">
            {errors.preferences}
          </p>
        )}
        <div className="two">
          {preferenceFields.map(([key, label, max]) => {
            const own = describe(key, errors);
            const shared = [
              "service-preferences-hint",
              errors.preferences && "service-preferences-error",
            ].filter(Boolean);
            return (
              <Labelled key={key} k={key} label={label} errors={errors}>
                <input
                  name={key}
                  maxLength={max}
                  defaultValue={values[key]}
                  {...own}
                  aria-invalid={
                    own["aria-invalid"] ??
                    (errors.preferences ? true : undefined)
                  }
                  aria-describedby={[own["aria-describedby"], ...shared]
                    .filter(Boolean)
                    .join(" ")}
                />
              </Labelled>
            );
          })}
        </div>
      </details>
      <div className="two">
        <Labelled
          k="name"
          label="Full name"
          errors={errors}
          hint="Use a fictional name."
        >
          <input
            name="name"
            autoComplete="name"
            maxLength={120}
            required
            defaultValue={values.name}
            {...describe("name", errors, true)}
          />
        </Labelled>
        <Labelled
          k="phone"
          label="Phone number"
          errors={errors}
          hint="Use a fictional Kenyan mobile number, for example 0712 345 678 or +254 712 345 678."
        >
          <input
            type="tel"
            name="phone"
            inputMode="tel"
            autoComplete="tel"
            maxLength={35}
            required
            defaultValue={values.phone}
            {...describe("phone", errors, true)}
          />
        </Labelled>
      </div>
      <Submit>Submit service request</Submit>
    </form>
  );
}

export function ServiceRequestForm({
  action,
  initialKey,
  types,
  branches,
  initial,
}: {
  action: Action;
  initialKey: string;
  types: Offer[];
  branches: { id: string; name: string }[];
  /** A preselection from the need the shopper chose; never a submitted value. */
  initial?: ServiceValues;
}) {
  const [current, setCurrent] = useState<{
    key: string;
    initial?: ServiceValues;
    started?: boolean;
  }>({ key: initialKey, initial });
  const [references, setReferences] = useState<string[]>([]);
  return (
    <>
      {references.length > 0 && (
        <p className="muted">
          {references.length === 1
            ? "Pilot test request recorded from this page: "
            : "Pilot test requests recorded from this page: "}
          <strong>{references.join(", ")}</strong>
        </p>
      )}
      <RequestForm
        key={current.key}
        action={action}
        requestKey={current.key}
        types={types}
        branches={branches}
        initial={current.initial}
        focusFirst={!!current.started}
        onNew={(key, { reference, values }) => {
          if (reference) setReferences((r) => [...r, reference]);
          setCurrent({ key, initial: values, started: true });
        }}
      />
    </>
  );
}
