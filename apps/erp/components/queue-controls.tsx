import Link from "next/link";
import { Field } from "@hair/ui";
import {
  pageSummary,
  queueHref,
  type Paged,
  type Params,
  type QueueKeys,
  type QueueState,
} from "@/lib/queue";

export type QueueOption = { value: string; label: string };

export function QueueControls({
  path,
  params,
  keys,
  state,
  statuses,
  label,
  searchLabel,
  submitLabel = "Apply filters",
  focus,
}: {
  path: string;
  params: Params;
  keys: QueueKeys;
  state: QueueState;
  statuses?: QueueOption[];
  label: string;
  searchLabel: string;
  submitLabel?: string;
  focus?: { key: string; value: string; options: QueueOption[] };
}) {
  const own = new Set([...Object.values(keys), ...(focus ? [focus.key] : [])]);
  // Remount when this queue's applied filters change: a client-side reset (Clear search) does not re-apply a select's defaultValue.
  return (
    <form
      key={JSON.stringify([state.q, state.status, focus?.value ?? ""])}
      method="get"
      action={path}
      role="search"
      aria-label={label}
      className="form"
    >
      {Object.entries(params).map(([key, value]) =>
        own.has(key) || typeof value !== "string" ? null : (
          <input key={key} type="hidden" name={key} value={value} />
        ),
      )}
      <div className={statuses ? "two" : undefined}>
        <Field label={searchLabel}>
          <input
            type="search"
            name={keys.q}
            defaultValue={state.q}
            maxLength={80}
          />
        </Field>
        {statuses && (
          <Field label="Show">
            <select name={keys.status} defaultValue={state.status}>
              {statuses.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {focus && (
        <Field label="Due date or assignment (open jobs only)">
          <select name={focus.key} defaultValue={focus.value}>
            {focus.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="actions">
        <button type="submit" className="button secondary">
          {submitLabel}
        </button>
        {(state.q || state.offset > 0 || focus?.value) && (
          <Link
            href={queueHref(path, params, {
              [keys.q]: undefined,
              [keys.offset]: undefined,
              ...(focus ? { [focus.key]: undefined } : {}),
            })}
          >
            Clear search
          </Link>
        )}
      </div>
    </form>
  );
}

export function Pager({
  path,
  params,
  keys,
  page,
  noun,
}: {
  path: string;
  params: Params;
  keys: QueueKeys;
  page: Paged<unknown>;
  noun: string;
}) {
  const summary = pageSummary(page);
  const prev = Math.max(0, page.offset - page.limit);
  return (
    <nav aria-label={`${noun} pages`} className="actions">
      {summary ? (
        <p className="muted">{summary}</p>
      ) : (
        page.offset > 0 && (
          <p className="muted">
            This page is past the last {noun}; the list has changed.
          </p>
        )
      )}
      {page.offset > 0 && (
        <Link
          href={queueHref(path, params, {
            [keys.offset]: summary && prev ? String(prev) : undefined,
          })}
        >
          {summary ? `Previous ${noun}` : `Back to the first ${noun}`}
        </Link>
      )}
      {page.hasMore && (
        <Link
          href={queueHref(path, params, {
            [keys.offset]: String(page.offset + page.limit),
          })}
        >
          Next {noun}
        </Link>
      )}
    </nav>
  );
}
