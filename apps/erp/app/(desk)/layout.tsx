import Link from "next/link";
import { Building2, LogOut } from "lucide-react";
import { has, me } from "@/lib/api";
import { logout } from "@/lib/auth-actions";
import { Nav } from "@/components/nav";
import { QuickFind } from "@/components/quick-find";
import { DeskIcon } from "@/components/desk-icon";
import { destinationsFor, roleLabel } from "@/components/destinations";

export default async function DeskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await me();
  const { links, destinations, searches, action } = destinationsFor((p) =>
    has(user, p),
  );
  const role = roleLabel(user.roles);
  const initials = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
  return (
    <div className="desk">
      <header className="staff-top">
        <div className="staff-bar">
          <Link href="/" className="desk-brand">
            <img
              src="/brand/hair-innovate-mark.svg"
              alt=""
              width={22}
              height={29}
            />
            <span>
              Hair Innovate<span className="sr-only"> staff workspace</span>
            </span>
          </Link>
          {user.branchName && (
            <p className="desk-branch">
              <Building2 aria-hidden="true" size={16} strokeWidth={1.75} />
              <span>
                <span className="sr-only">Branch: </span>
                {user.branchName}
              </span>
            </p>
          )}
          {action && (
            <Link href={action.href} className="desk-action">
              <DeskIcon name={action.icon} />
              {action.name}
            </Link>
          )}
          <div className="desk-tools">
            <QuickFind destinations={destinations} searches={searches} />
            <div className="account">
              <span className="avatar" aria-hidden="true">
                {initials}
              </span>
              <span className="who">
                <strong>{user.name}</strong>
                {role && <small>{role}</small>}
              </span>
            </div>
            <form action={logout}>
              <button className="sign-out" title="Sign out">
                <LogOut aria-hidden="true" size={16} strokeWidth={1.75} />
                <span>Sign out</span>
              </button>
            </form>
          </div>
        </div>
        <Nav links={links} />
      </header>
      {/* Focusable skip-link target, so keyboard focus (and the next Tab) lands inside main. */}
      <main id="main" tabIndex={-1} className="workspace">
        {children}
      </main>
    </div>
  );
}
