"use client";
import Link from "next/link";
import { Heading } from "@hair/ui";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="stack">
      <Heading eyebrow="Human Hair Centre" title="Something went wrong">
        We couldn’t load this page or confirm the result of your last step. If
        you were placing an order or changing your bag, check your bag or Track
        your order before trying again.
      </Heading>
      <div className="actions">
        <button className="button" onClick={reset}>
          Try again
        </button>
        <Link href="/cart">View your bag</Link>
        <Link href="/track">Track your order</Link>
      </div>
    </div>
  );
}
