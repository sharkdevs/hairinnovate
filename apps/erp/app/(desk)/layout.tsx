import Link from "next/link";
import { Brand } from "@hair/ui";
import { has, me } from "@/lib/api";
import { logout } from "@/lib/auth-actions";
import { Nav } from "@/components/nav";
export default async function DeskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await me();
  const links = [
    ["/", "Dashboard", ""],
    ["/catalogue", "Catalogue", "catalogue.read"],
    ["/inventory", "Inventory", "inventory.read"],
    ["/procurement", "Procurement", "procurement.manage"],
    ["/pos", "Point of sale", "sales.create"],
    ["/orders", "Orders", "orders.read"],
    ["/services", "Services", "services.manage"],
    ["/work", "My jobs", "services.work"],
    ["/customers", "Customers", "customers.manage"],
    ["/trade", "Trade", "trade.manage"],
    ["/inbox", "Inbox", "communications.manage"],
    ["/reports", "Reports", "reports.read"],
    ["/team", "Staff access", "users.manage"],
    ["/audit", "Audit", "audit.read"],
  ]
    .filter(([, , perm]) => !perm || has(user, perm))
    .map(([href, name]) => ({ href, name }));
  return (
    <>
      <header className="staff-top">
        <div className="shell">
          <Link href="/" title="Dashboard">
            <Brand staff />
          </Link>
          <div className="account">
            <span>{user.name}</span>
            <form action={logout}>
              <button className="link-button">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <Nav links={links} />
      {/* Focusable skip-link target, so keyboard focus (and the next Tab) lands inside main. */}
      <main id="main" tabIndex={-1} className="workspace shell">
        {children}
      </main>
    </>
  );
}
