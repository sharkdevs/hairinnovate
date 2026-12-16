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
import { CalendarIcon, FilterIcon, Lens } from "./care";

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
  // The first option of each filter is its default; any other applied choice shows as an active chip.
  const statusActive = !!statuses && state.status !== statuses[0]?.value;
  const focusActive =
    !!focus && focus.value !== (focus.options[0]?.value ?? "");
  // Remount when this queue's applied filters change: a client-side reset (Clear search) does not re-apply a select's defaultValue.
  return (
    <form
      key={JSON.stringify([state.q, state.status, focus?.value ?? ""])}
      method="get"
      action={path}
      role="search"
      aria-label={label}
      className="care-search"
    >
      {Object.entries(params).map(([key, value]) =>
        own.has(key) || typeof value !== "string" ? null : (
          <input key={key} type="hidden" name={key} value={value} />
        ),
      )}
      <div className="care-search-field">
        <Field label={searchLabel}>
          <input
            type="search"
            name={keys.q}
            defaultValue={state.q}
            maxLength={80}
            placeholder={`${searchLabel}…`}
          />
        </Field>
        <Lens />
      </div>
      <div className="care-chips">
        {statuses && (
          <div className="care-chip" data-active={statusActive || undefined}>
            <FilterIcon />
            <Field label="Show">
              <select name={keys.status} defaultValue={state.status}>
                {statuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {focus && (
          <div className="care-chip" data-active={focusActive || undefined}>
            <CalendarIcon />
            <Field label="Due date or assignment (open jobs only)">
              <select name={focus.key} defaultValue={focus.value}>
                {focus.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <button type="submit" className="button secondary care-apply">
          {submitLabel}
        </button>
        {(state.q || state.offset > 0 || focus?.value) && (
          <Link
            className="care-clear"
            href={queueHref(path, params, {
              [keys.q]: undefined,
              [keys.offset]: undefined,
              ...(focus ? { [focus.key]: undefined } : {}),
            })}
          >
            Clear search <span aria-hidden="true">×</span>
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
    <nav aria-label={`${noun} pages`} className="care-pager">
      {summary ? (
        <p>{summary}</p>
      ) : (
        page.offset > 0 && (
          <p>This page is past the last {noun}; the list has changed.</p>
        )
      )}
      {(page.offset > 0 || page.hasMore) && (
        <div className="care-pager-links">
          {page.offset > 0 && (
            <Link
              className="care-page"
              href={queueHref(path, params, {
                [keys.offset]: summary && prev ? String(prev) : undefined,
              })}
            >
              <span aria-hidden="true">‹</span>
              {summary ? `Previous ${noun}` : `Back to the first ${noun}`}
            </Link>
          )}
          {page.hasMore && (
            <Link
              className="care-page"
              href={queueHref(path, params, {
                [keys.offset]: String(page.offset + page.limit),
              })}
            >
              Next {noun}
              <span aria-hidden="true">›</span>
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}
