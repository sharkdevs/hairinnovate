"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DeskIcon } from "./desk-icon";
import type { IconKey } from "./destinations";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * One unwrapped row of the account's areas. When the row is wider than the frame it scrolls
 * sideways: keyboard focus scrolls links into view, the current area is brought into view on each
 * navigation, and the edge buttons serve pointer users (they stay out of the tab order).
 */
export function Nav({
  links,
}: {
  links: { href: string; name: string; icon: IconKey }[];
}) {
  const path = usePathname();
  const row = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const update = () =>
      setEdges({
        start: el.scrollLeft > 1,
        end: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
      });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      resize.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = row.current;
    const active = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !active) return;
    const room = 40;
    if (active.offsetLeft < el.scrollLeft + room)
      el.scrollLeft = Math.max(0, active.offsetLeft - room);
    else if (
      active.offsetLeft + active.offsetWidth >
      el.scrollLeft + el.clientWidth - room
    )
      el.scrollLeft =
        active.offsetLeft + active.offsetWidth - el.clientWidth + room;
  }, [path]);

  const step = (direction: 1 | -1) =>
    row.current?.scrollBy({
      left: direction * row.current.clientWidth * 0.7,
      behavior: reduced() ? "auto" : "smooth",
    });

  return (
    <nav
      className="staff-nav"
      aria-label="Staff navigation"
      data-more-start={edges.start || undefined}
      data-more-end={edges.end || undefined}
    >
      <button
        type="button"
        className="nav-step start"
        tabIndex={-1}
        aria-hidden="true"
        hidden={!edges.start}
        onClick={() => step(-1)}
      >
        <ChevronLeft size={16} strokeWidth={1.75} />
      </button>
      <div className="nav-row" ref={row}>
        {links.map(({ href, name, icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={
              path === href || (href !== "/" && path.startsWith(`${href}/`))
                ? "page"
                : undefined
            }
          >
            <DeskIcon name={icon} />
            <span>{name}</span>
          </Link>
        ))}
      </div>
      <button
        type="button"
        className="nav-step end"
        tabIndex={-1}
        aria-hidden="true"
        hidden={!edges.end}
        onClick={() => step(1)}
      >
        <ChevronRight size={16} strokeWidth={1.75} />
      </button>
    </nav>
  );
}
