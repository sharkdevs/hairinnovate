import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" tabIndex={-1} className="state-page">
      <section className="desk-state card" aria-labelledby="not-found">
        <img
          src="/brand/hair-innovate-mark.svg"
          alt=""
          width={26}
          height={34}
        />
        <h1 id="not-found">Page not found</h1>
        <p>This address doesn’t match a staff screen or record you can open.</p>
        <div className="actions">
          <Link className="button" href="/">
            Return to dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
