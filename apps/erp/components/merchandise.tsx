import Link from "next/link";

export function SearchField({
  label,
  value,
  placeholder,
  maxLength = 120,
}: {
  label: string;
  value: string;
  placeholder: string;
  maxLength?: number;
}) {
  return (
    <label className="merch-search">
      <span className="sr-only">{label}</span>
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <circle cx="10.5" cy="10.5" r="7" />
        <path d="m16 16 5 5" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        name="q"
        defaultValue={value}
        placeholder={placeholder}
        maxLength={maxLength}
      />
    </label>
  );
}

export function FilterChip({ label, href }: { label: string; href: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="merch-chip"
      aria-label={`Remove ${label}`}
    >
      {label}
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <path d="m3 3 10 10M3 13 13 3" />
      </svg>
    </Link>
  );
}

export function ProductStatus({
  product,
}: {
  product: { published: boolean; archived: boolean };
}) {
  const status = product.archived
    ? "Archived"
    : product.published
      ? "Published"
      : "Draft";
  return (
    <span className="merch-status" data-state={status}>
      {status}
    </span>
  );
}
