import type { ReactNode } from "react";
import { Money } from "@hair/ui";
import type { Tone } from "@/lib/order-display";
import "./sales-ui.css";

const paths = {
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2.5" />
      <path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6" />
    </>
  ),
  register: (
    <>
      <rect x="4" y="3.5" width="16" height="6.5" rx="2" />
      <path d="M6 10v9.5h12V10M9.5 14.5h5" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17" />
    </>
  ),
  briefcase: (
    <>
      <rect x="3.5" y="7" width="17" height="12.5" rx="2.5" />
      <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 13h17" />
    </>
  ),
  left: <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />,
  right: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  down: <path d="m6 9.5 6 6 6-6" />,
  reset: (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5" />
      <path d="M4.5 4.5v4h4" />
    </>
  ),
  tag: (
    <>
      <path d="M3.5 12.2V4.5h7.7l9.3 9.3-7.7 7.7z" />
      <circle cx="7.8" cy="8.8" r="1.1" />
    </>
  ),
  hash: <path d="M9.5 4 8 20M16 4l-1.5 16M4.5 9h15.5M4 15h15.5" />,
  printer: (
    <>
      <path d="M7 9V3.5h10V9M7 17.5H4.5V10h15v7.5H17" />
      <rect x="7" y="14" width="10" height="6.5" />
    </>
  ),
  back: <path d="M19 12H5.5m5.5-5.5L5.5 12l5.5 5.5" />,
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2.5" />
      <path d="M4 10h16M9 3.5v3M15 3.5v3" />
    </>
  ),
  wallet: (
    <>
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3" />
      <rect x="4" y="8" width="16" height="11.5" rx="2.5" />
      <path d="M15.5 13.7h2.5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.5 20c.5-3.6 3.7-5.5 7.5-5.5s7 1.9 7.5 5.5" />
    </>
  ),
} as const;
export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className ? `sx-icon ${className}` : "sx-icon"}
    >
      {paths[name]}
    </svg>
  );
}

const channelIcons: Record<string, IconName> = {
  POS: "register",
  ONLINE: "globe",
  TRADE: "briefcase",
};
export const channelIcon = (channel: string): IconName =>
  channelIcons[channel] ?? "receipt";

// Page title and one quiet line of context; keeps .page-heading so existing journeys can still read it.
export function PageHead({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-heading sx-head">
      <div className="sx-head-text">
        <h1 className="sx-title">{title}</h1>
        {children && <div className="sx-sub">{children}</div>}
      </div>
      {actions && <div className="sx-head-actions">{actions}</div>}
    </header>
  );
}

export function Pill({
  tone = "neutral",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span className="sx-pill" data-tone={tone}>
      {children}
    </span>
  );
}

// Green for money in hand, red for money still owed; the figure is always printed in full.
export function Amount({
  amount,
  currency,
  tone,
}: {
  amount: string;
  currency: string;
  tone?: "good" | "bad" | "quiet";
}) {
  return (
    <span className="sx-amount" data-tone={tone}>
      <Money amount={amount} currency={currency} />
    </span>
  );
}

// The identity session supplies this file in the ERP's public folder; it is decorative beside the name.
export function BrandMark({ height = 40 }: { height?: number }) {
  return (
    <img
      className="sx-mark"
      src="/brand/hair-innovate-mark.svg"
      alt=""
      width={Math.round(height * 0.763)}
      height={height}
    />
  );
}
