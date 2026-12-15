"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
export function Nav({ links }: { links: { href: string; name: string }[] }) {
  const path = usePathname();
  return (
    <div className="staff-nav">
      <nav className="shell" aria-label="Staff navigation">
        {links.map(({ href, name }) => (
          <Link
            key={href}
            href={href}
            aria-current={
              path === href || (href !== "/" && path.startsWith(`${href}/`))
                ? "page"
                : undefined
            }
          >
            {name}
          </Link>
        ))}
      </nav>
    </div>
  );
}
