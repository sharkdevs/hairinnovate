import { cloneElement, useId, type ReactElement, type ReactNode } from "react";

export function Brand({ staff = false }: { staff?: boolean }) {
  return (
    <span className="brand">
      <span className="brand-name">
        Hair Innovate<span aria-hidden="true">.</span>
      </span>
      <span className="brand-label">
        {staff ? "Staff workspace" : "Human Hair Centre"}
      </span>
    </span>
  );
}

export function Heading({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {children && <div className="intro">{children}</div>}
    </header>
  );
}

export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <div>{children}</div>
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactElement<{ id?: string }>;
}) {
  const generated = useId(),
    id = children.props.id ?? generated;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
    </div>
  );
}

export function Money({
  amount,
  currency,
}: {
  amount: string;
  currency: string;
}) {
  // Decimal strings may drop trailing zeros (55.50 arrives as "55.5"); always show both minor units.
  const [whole, fraction = ""] = amount.split(".");
  return (
    <span className="money">
      {currency} {whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.
      {fraction.padEnd(2, "0")}
    </span>
  );
}

export function statusLabel(status: string) {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
}

export function localDate(value: string) {
  return new Intl.DateTimeFormat("en-KE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date(value));
}
