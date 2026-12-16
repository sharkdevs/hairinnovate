export default function Loading() {
  return (
    <div className="desk-loading">
      <p role="status" className="loading-note">
        <span className="spinner" aria-hidden="true" />
        Loading workspace records…
      </p>
      <div className="skeleton" aria-hidden="true">
        <span className="title" />
        <span />
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
