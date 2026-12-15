"use client";
import { Heading } from "@hair/ui";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="stack">
      <Heading eyebrow="Human Hair Centre" title="We couldn’t load this page">
        Your details haven’t been changed. Please try again.
      </Heading>
      <button className="button" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
