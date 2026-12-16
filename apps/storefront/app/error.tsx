"use client";
import Link from "next/link";
import { Heading } from "@hair/ui";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="stack">
      <Heading title="Something went wrong">
        We couldn’t load this page or confirm the result of your last step. If
        you were placing an order or changing your cart, check your cart or
        Track your order before trying again.
      </Heading>
      <div className="actions">
        <button className="button" onClick={reset}>
          Try again
        </button>
        <Link href="/cart">View your cart</Link>
        <Link href="/track">Track your order</Link>
      </div>
    </div>
  );
}
