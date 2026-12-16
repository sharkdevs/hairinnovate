"use client";
import { RotateCw } from "lucide-react";

// The desk header and navigation stay usable when one screen fails to load.
export default function DeskError({ reset }: { reset: () => void }) {
  return (
    <section className="desk-state" aria-labelledby="desk-error">
      <span className="state-icon warn" aria-hidden="true">
        <RotateCw size={20} strokeWidth={1.75} />
      </span>
      <h1 id="desk-error">Workspace unavailable</h1>
      <p>The service couldn’t load this page. Please try again.</p>
      <div className="actions">
        <button className="button" onClick={reset}>
          Try again
        </button>
      </div>
    </section>
  );
}
