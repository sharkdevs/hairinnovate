"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Empty, Money, statusLabel } from "@hair/ui";
import { orderStatuses } from "@/lib/orders";
import {
  owes,
  type RegisterChip,
  type RegisterRow,
  type RegisterView,
} from "@/lib/order-display";
import {
  copyNote,
  pageState,
  pruneSelection,
  referenceList,
  selectionLabel,
  toggleOne,
  togglePage,
  totalsByCurrency,
  type CurrencyTotals,
} from "@/lib/order-selection";
import { Amount, Icon, Pill, channelIcon } from "./sales-ui";

const unchanging = () => () => {};
// False while the server's HTML is showing. A checkbox ticked before React takes over would be
// reset by hydration, so the selection controls stay inert until then; search and paging are
// plain links and a GET form, which work either way.
function useHydrated() {
  return useSyncExternalStore(
    unchanging,
    () => true,
    () => false,
  );
}

async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function Sum({
  amount,
  currency,
}: {
  amount: string | null;
  currency: string;
}) {
  return amount === null ? (
    <span>—</span>
  ) : (
    <Money amount={amount} currency={currency} />
  );
}

function TotalsLine({ totals }: { totals: CurrencyTotals }) {
  return (
    <span className="sx-bar-total">
      <span>
        Total <Sum amount={totals.total} currency={totals.currency} />
      </span>
      <span data-owed={totals.balance !== null && owes(totals.balance)}>
        Balance due <Sum amount={totals.balance} currency={totals.currency} />
      </span>
    </span>
  );
}

function Chip({ chip }: { chip: RegisterChip }) {
  return (
    <li>
      <Link
        className="sx-chip"
        href={chip.href}
        aria-label={`${chip.label} ${chip.value}, remove filter`}
      >
        <Icon name={chip.key === "status" ? "tag" : "hash"} size={15} />
        <span>
          <span className="sx-chip-key">{chip.label}</span> {chip.value}
        </span>
        <Icon name="x" size={14} />
      </Link>
    </li>
  );
}

function Filters({ view }: { view: RegisterView }) {
  const referenceId = useId(),
    statusId = useId();
  const active = view.chips.length > 0;
  return (
    // Remount on filter change: client navigation (Clear filters, back) does not re-apply a field's default.
    <form
      key={view.filterKey}
      action="/orders"
      className="sx-filters"
      role="search"
      aria-label="Find orders"
    >
      <div className="sx-search-row">
        <div className="sx-search">
          <label className="sx-sr" htmlFor={referenceId}>
            Order or receipt reference
          </label>
          <input
            id={referenceId}
            name="reference"
            type="search"
            defaultValue={view.reference}
            maxLength={64}
            placeholder="Enter the full HI- or RCT- reference"
            autoComplete="off"
          />
        </div>
        <button className="sx-btn">Find reference</button>
      </div>
      <div className="sx-toolbar">
        {active && (
          <ul className="sx-chips" aria-label="Active filters">
            {view.chips.map((chip) => (
              <Chip key={chip.key} chip={chip} />
            ))}
          </ul>
        )}
        <div className="sx-select">
          <label className="sx-sr" htmlFor={statusId}>
            Order status
          </label>
          <select
            id={statusId}
            name="status"
            defaultValue={view.status}
            data-active={view.status ? "true" : undefined}
          >
            <option value="">All statuses</option>
            {orderStatuses.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
          <Icon name="down" size={16} />
        </div>
        {active && (
          <Link className="sx-clear" href={view.clearHref}>
            <Icon name="reset" size={15} />
            Clear filters
          </Link>
        )}
      </div>
    </form>
  );
}

// Each cell carries its own label: narrow screens stack a row into labelled fields instead of scrolling sideways.
const columns = [
  { key: "order", heading: "Order", label: "Order" },
  { key: "receipt", heading: "Receipt", label: "Receipt" },
  { key: "channel", heading: "Channel", label: "Channel" },
  { key: "status", heading: "Status", label: "Status" },
  { key: "payment", heading: "Payment", label: "Payment" },
  { key: "total", heading: "Total", label: "Total" },
  { key: "balance", heading: "Balance", label: "Balance" },
  { key: "created", heading: "Created (Nairobi)", label: "Created" },
] as const;
const labelOf = Object.fromEntries(columns.map((c) => [c.key, c.label]));

function OrderCells({ row }: { row: RegisterRow }) {
  return (
    <>
      <td role="cell" data-col="order" data-label={labelOf.order}>
        <span className="sx-ident">
          <span className="sx-tile" data-tone="info">
            <Icon name="receipt" size={16} />
          </span>
          <Link
            className="sx-order-link"
            href={row.href}
            title={row.orderNumber}
          >
            {row.orderNumber}
          </Link>
        </span>
      </td>
      <td role="cell" data-col="receipt" data-label={labelOf.receipt}>
        {row.receiptNumber ? (
          <span className="sx-ref" title={row.receiptNumber}>
            {row.receiptNumber}
          </span>
        ) : (
          <span className="sx-none">—</span>
        )}
      </td>
      <td role="cell" data-col="channel" data-label={labelOf.channel}>
        <span className="sx-channel">
          <span className="sx-tile" data-tone="neutral">
            <Icon name={channelIcon(row.channel)} size={15} />
          </span>
          {row.channel}
        </span>
      </td>
      <td role="cell" data-col="status" data-label={labelOf.status}>
        <Pill tone={row.statusTone}>{statusLabel(row.status)}</Pill>
        {row.holdEnds && (
          <small className="sx-hold">
            Hold ends{" "}
            <time dateTime={row.holdEnds.iso}>{row.holdEnds.text}</time>{" "}
            (Nairobi)
          </small>
        )}
      </td>
      <td role="cell" data-col="payment" data-label={labelOf.payment}>
        <Pill tone={row.paymentTone}>{statusLabel(row.paymentStatus)}</Pill>
      </td>
      <td
        role="cell"
        className="sx-num"
        data-col="total"
        data-label={labelOf.total}
      >
        <Amount amount={row.total} currency={row.currency} />
      </td>
      <td
        role="cell"
        className="sx-num"
        data-col="balance"
        data-label={labelOf.balance}
      >
        <Amount
          amount={row.balance}
          currency={row.currency}
          tone={owes(row.balance) ? "bad" : "good"}
        />
      </td>
      <td role="cell" data-col="created" data-label={labelOf.created}>
        <time className="sx-when" dateTime={row.createdAt}>
          <span>{row.date}</span>
          <span className="sx-time">{row.time}</span>
        </time>
      </td>
    </>
  );
}

function Register({ view }: { view: RegisterView }) {
  const { rows } = view;
  const hydrated = useHydrated();
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [note, setNote] = useState<{ text: string; copied: boolean }>();
  const [fallback, setFallback] = useState("");
  const pageBox = useRef<HTMLInputElement>(null);
  const ids = rows.map((row) => row.id);
  // Rows that left the list (a refresh, a changed page) are never counted as selected.
  const selected = pruneSelection(picked, ids);
  const chosen = rows.filter((row) => selected.has(row.id));
  const state = pageState(selected, ids);
  const pageTotals = totalsByCurrency(rows);
  const chosenTotals = totalsByCurrency(chosen);
  const [seen, setSeen] = useState("");

  useEffect(() => {
    if (pageBox.current) pageBox.current.indeterminate = state === "some";
  }, [state]);
  // Feedback and the manual-copy text belong to one selection; a changed selection retires them.
  const signature = chosen.map((row) => row.id).join(",");
  if (signature !== seen) {
    setSeen(signature);
    setNote(undefined);
    setFallback("");
  }

  const cancel = () => {
    setPicked(new Set());
    pageBox.current?.focus();
  };
  const copy = async () => {
    const text = referenceList(chosen);
    const copied = await copyToClipboard(text);
    setNote({ text: copyNote(chosen.length, copied), copied });
    setFallback(copied ? "" : text);
  };

  return (
    <div
      className="sx-register-body"
      onKeyDown={(event) => {
        // Escape in the search box keeps its own meaning (clearing the text).
        if (
          event.target instanceof HTMLInputElement &&
          event.target.type === "search"
        )
          return;
        if (event.key === "Escape" && chosen.length) {
          event.preventDefault();
          cancel();
        }
      }}
    >
      <h2 className="sx-sr">Order register</h2>
      <Filters view={view} />
      {rows.length ? (
        <div
          className="scroll-table sx-scroll"
          tabIndex={0}
          role="region"
          aria-label="Orders table"
        >
          <table className="sx-table sx-orders" role="table">
            <caption className="sx-sr">
              Orders {view.from}–{view.to}, newest first. Use the checkboxes to
              select orders.
            </caption>
            <thead role="rowgroup">
              <tr role="row">
                <th
                  scope="col"
                  role="columnheader"
                  className="sx-pick"
                  data-col="pick"
                >
                  <label className="sx-pick-all">
                    <input
                      ref={pageBox}
                      type="checkbox"
                      aria-label="Select all orders on this page"
                      checked={state === "all"}
                      inert={!hydrated}
                      onChange={() => setPicked(togglePage(selected, ids))}
                    />
                    <span className="sx-pick-text">
                      Select all orders on this page
                    </span>
                  </label>
                </th>
                {columns.map(({ key, heading }) => (
                  <th
                    key={key}
                    scope="col"
                    role="columnheader"
                    data-col={key}
                    className={
                      key === "total" || key === "balance"
                        ? "sx-num"
                        : undefined
                    }
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rows.map((row) => (
                <tr
                  key={row.id}
                  role="row"
                  data-selected={selected.has(row.id) ? "true" : undefined}
                >
                  <th
                    scope="row"
                    role="rowheader"
                    className="sx-pick"
                    data-col="pick"
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select order ${row.orderNumber}`}
                      checked={selected.has(row.id)}
                      inert={!hydrated}
                      onChange={() => setPicked(toggleOne(selected, row.id))}
                    />
                  </th>
                  <OrderCells row={row} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title={
            view.reference || view.status ? "No matching order" : "No orders"
          }
        >
          {view.reference
            ? "Check the full order or receipt reference and status for this branch."
            : view.status
              ? "No branch orders have this status."
              : "Sales and online orders will appear here."}
        </Empty>
      )}
      <div className="sx-foot">
        <nav className="sx-pager" aria-label="Order pages">
          {view.previousHref ? (
            <Link className="sx-page-link" href={view.previousHref}>
              <Icon name="left" size={16} />
              Previous orders
            </Link>
          ) : null}
          {rows.length > 0 && (
            <p className="sx-page-now">
              <strong>Page {view.page}</strong>
              <span>
                Orders {view.from}–{view.to}
              </span>
            </p>
          )}
          {view.nextHref ? (
            <Link className="sx-page-link" href={view.nextHref}>
              Next orders
              <Icon name="right" size={16} />
            </Link>
          ) : null}
        </nav>
        {pageTotals.length > 0 && (
          <p className="sx-page-totals">
            <span className="sx-foot-label">On this page</span>
            {pageTotals.map((totals) => (
              <TotalsLine key={totals.currency} totals={totals} />
            ))}
          </p>
        )}
      </div>
      {chosen.length > 0 && (
        <div className="sx-bar" role="region" aria-label="Selected orders">
          <p className="sx-bar-count" role="status">
            <strong>{selectionLabel(chosen.length)}</strong>
          </p>
          <button type="button" className="sx-bar-cancel" onClick={cancel}>
            Cancel selection
          </button>
          <div className="sx-bar-sums">
            {chosenTotals.map((totals) => (
              <TotalsLine key={totals.currency} totals={totals} />
            ))}
          </div>
          <button type="button" className="sx-bar-btn" onClick={copy}>
            <Icon name="copy" size={16} />
            Copy references
          </button>
          {note && (
            <p
              className="sx-bar-note"
              role="status"
              data-failed={note.copied ? undefined : "true"}
            >
              {note.text}
            </p>
          )}
          {fallback && (
            <textarea
              className="sx-bar-fallback"
              readOnly
              rows={Math.min(chosen.length, 6)}
              aria-label="Selected order references"
              value={fallback}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function OrderRegister({ view }: { view: RegisterView }) {
  // A new page, filter or reference starts a fresh selection.
  return <Register key={view.queryKey} view={view} />;
}
