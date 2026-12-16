import Link from "next/link";
import { Pager } from "./queue-controls";
import { readQueue, type Paged, type Params } from "@/lib/queue";
import styles from "./administration-list.module.css";

const keys = { q: "q", offset: "offset", status: "status" };
export const adminListState = (params: Params) =>
  readQueue(params, keys, "ALL", ["ALL"]);

export function AdminSearch({
  path,
  label,
  q,
}: {
  path: string;
  label: string;
  q: string;
}) {
  return (
    <form
      key={q}
      method="get"
      action={path}
      role="search"
      aria-label={label}
      className={styles.search}
    >
      <div>
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <input
          type="search"
          name="q"
          aria-label={label}
          placeholder={label}
          defaultValue={q}
          maxLength={80}
        />
      </div>
      <button type="submit" className="button secondary">
        Search
      </button>
      {q && <Link href={path}>Clear search</Link>}
    </form>
  );
}

export function AdminPager({
  path,
  q,
  page,
  noun,
}: {
  path: string;
  q: string;
  page: Paged<unknown>;
  noun: string;
}) {
  return (
    <Pager path={path} params={{ q }} keys={keys} page={page} noun={noun} />
  );
}
