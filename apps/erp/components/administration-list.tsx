import Link from "next/link";
import { Field } from "@hair/ui";
import { Pager } from "./queue-controls";
import { readQueue, type Paged, type Params } from "@/lib/queue";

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
      method="get"
      action={path}
      role="search"
      aria-label={label}
      className="row"
    >
      <Field label={label}>
        <input type="search" name="q" defaultValue={q} maxLength={80} />
      </Field>
      <button className="button secondary">Search</button>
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
