import "./care.css";
import type { ReactNode } from "react";
import { statusLabel } from "@hair/ui";

// Shared presentation for the customer care and service screens. Nothing here reads or changes data.
const tones: Record<string, string> = {
  REQUESTED: "new",
  RECEIVED: "new",
  QUEUED: "new",
  ASSESSMENT: "work",
  IN_PROGRESS: "work",
  QUALITY_CHECK: "work",
  PROCESSING: "work",
  AWAITING_CUSTOMER_APPROVAL: "wait",
  ON_HOLD: "wait",
  RETRY: "wait",
  PENDING: "wait",
  PENDING_PAYMENT: "wait",
  APPROVED: "ok",
  CONFIRMED: "ok",
  READY_FOR_COLLECTION: "ok",
  READY_FOR_PICKUP: "ok",
  READY_FOR_DISPATCH: "ok",
  SHIPPED: "ok",
  RECORDED_OFFLINE: "ok",
  GRANTED: "ok",
  OFFERED: "ok",
  CANCELLED: "stop",
  DECLINED: "stop",
  SUSPENDED: "stop",
  FAILED: "stop",
  WITHDRAWN: "stop",
};
export const tone = (status: string) => tones[status] ?? "neutral";

export function Lozenge({
  status,
  children,
  className = "",
}: {
  status: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`care-lozenge ${className}`.trim()}
      data-tone={tone(status)}
    >
      {children ?? statusLabel(status)}
    </span>
  );
}

export function Lens() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <circle
        cx="8.5"
        cy="8.5"
        r="5.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path
        d="m13 13 4.25 4.25"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FilterIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M3.5 5h13M6 10h8M8.5 15h3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CalendarIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect
        x="3.25"
        y="4.25"
        width="13.5"
        height="12.5"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M3.5 8.25h13M7 2.75v3M13 2.75v3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

// The order a job moves through; hold and cancellation are shown on the status itself.
const stages: [string, string][] = [
  ["RECEIVED", "Received"],
  ["ASSESSMENT", "Assessment"],
  ["AWAITING_CUSTOMER_APPROVAL", "Awaiting approval"],
  ["APPROVED", "Approved"],
  ["IN_PROGRESS", "In progress"],
  ["QUALITY_CHECK", "Quality check"],
  ["READY_FOR_COLLECTION", "Ready"],
  ["COMPLETED", "Collected"],
];

export function StageTrack({
  status,
  heldFrom,
}: {
  status: string;
  heldFrom?: string | null;
}) {
  const at = stages.findIndex(
    ([key]) => key === (status === "ON_HOLD" ? heldFrom : status),
  );
  const stopped = status === "CANCELLED";
  return (
    <ol
      className="care-stages"
      aria-label="Service stages"
      data-stopped={stopped || undefined}
    >
      {stages.map(([key, label], i) => {
        const state = stopped
          ? "todo"
          : i < at || (key === "COMPLETED" && status === "COMPLETED")
            ? "done"
            : i === at
              ? status === "ON_HOLD"
                ? "held"
                : "current"
              : "todo";
        return (
          <li
            key={key}
            data-state={state}
            aria-current={
              state === "current" || state === "held" ? "step" : undefined
            }
          >
            {label}
            {state === "done" && <span className="care-sr"> (done)</span>}
            {state === "held" && <span className="care-sr"> (on hold)</span>}
          </li>
        );
      })}
    </ol>
  );
}
