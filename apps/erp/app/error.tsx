"use client";
import { Heading } from "@hair/ui";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" tabIndex={-1} className="workspace shell">
      <Heading title="Workspace unavailable">
        The service couldn’t load this page. Please try again.
      </Heading>
      <button className="button" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
