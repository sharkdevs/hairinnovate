import Link from "next/link";
import { LockKeyhole } from "lucide-react";
export default function Restricted() {
  return (
    <section className="desk-state" aria-labelledby="restricted">
      <span className="state-icon" aria-hidden="true">
        <LockKeyhole size={20} strokeWidth={1.75} />
      </span>
      <h1 id="restricted">Access restricted</h1>
      <p>Your current permissions do not include this action.</p>
      <div className="actions">
        <Link href="/" className="button">
          Return to dashboard
        </Link>
      </div>
    </section>
  );
}
