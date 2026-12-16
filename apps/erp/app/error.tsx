"use client";

// Reached when the desk itself (or sign-in) cannot render, so it carries its own landmark.
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" tabIndex={-1} className="state-page">
      <section className="desk-state card" aria-labelledby="app-error">
        <img
          src="/brand/hair-innovate-mark.svg"
          alt=""
          width={26}
          height={34}
        />
        <h1 id="app-error">Workspace unavailable</h1>
        <p>The service couldn’t load this page. Please try again.</p>
        <div className="actions">
          <button className="button" onClick={reset}>
            Try again
          </button>
          <a className="button secondary" href="/">
            Return to dashboard
          </a>
        </div>
      </section>
    </main>
  );
}
