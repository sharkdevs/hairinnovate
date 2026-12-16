"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Icon } from "./studio-icons";

export function Wordmark() {
  return (
    <span className="wordmark">
      <img
        src="/brand/hair-innovate-mark.svg"
        width="316"
        height="414"
        alt=""
      />
      <span>
        <strong>Hair Innovate</strong>
        <small>Human Hair Centre</small>
      </span>
    </span>
  );
}

export function ShopHeader({
  textures,
  notice = "Pilot preview: synthetic catalogue and test payments only",
}: {
  textures: string[];
  notice?: string;
}) {
  const [open, setOpen] = useState<"menu" | "search" | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const query = useRef<HTMLInputElement>(null);
  function toggle(panel: "menu" | "search") {
    const next = open === panel ? null : panel;
    setOpen(next);
    if (next === "search") requestAnimationFrame(() => query.current?.focus());
  }
  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    const button = open === "menu" ? menuButton : searchButton;
    setOpen(null);
    button.current?.focus();
  }
  function closeOnLink(event: MouseEvent) {
    if ((event.target as HTMLElement).closest("a")) setOpen(null);
  }
  return (
    <header
      className="shop-header"
      data-open={open ?? undefined}
      onKeyDown={closeOnEscape}
      onClick={closeOnLink}
    >
      <div className="utility">
        <div className="shell">
          <p>
            <span className="pilot-dot" aria-hidden="true" />
            {notice}
          </p>
          <nav aria-label="Help links">
            <Link href="/track">Order updates</Link>
            <Link href="/services/status">Service updates</Link>
            <Link href="/guide">Help &amp; FAQs</Link>
          </nav>
        </div>
      </div>
      <div className="mast shell">
        <div className="mast-toggles">
          <button
            ref={menuButton}
            type="button"
            className="icon-button"
            aria-label="Menu"
            aria-expanded={open === "menu"}
            aria-controls="shop-menu"
            onClick={() => toggle("menu")}
          >
            <Icon name={open === "menu" ? "close" : "menu"} />
          </button>
          <button
            ref={searchButton}
            type="button"
            className="icon-button"
            aria-label="Product finder"
            aria-expanded={open === "search"}
            aria-controls="mast-search"
            onClick={() => toggle("search")}
          >
            <Icon name="search" />
          </button>
        </div>
        <Link className="home-link" href="/">
          <Wordmark />
        </Link>
        <form
          id="mast-search"
          className="mast-search"
          action="/shop"
          role="search"
          aria-label="Catalogue search"
          onSubmit={() => setOpen(null)}
        >
          <label className="sr-only" htmlFor="mast-query">
            Search catalogue
          </label>
          <input
            ref={query}
            id="mast-query"
            type="search"
            name="q"
            maxLength={100}
            placeholder="Search wigs, bundles, textures or SKU"
          />
          <button type="submit" aria-label="Find products">
            <Icon name="search" />
          </button>
        </form>
        <nav className="mast-tools" aria-label="Your shop">
          <Link href="/contact" className="tool-showrooms">
            <Icon name="pin" />
            <span>Showrooms</span>
          </Link>
          <Link href="/account" aria-label="Account">
            <Icon name="account" />
            <span>Account</span>
          </Link>
          <Link href="/cart" aria-label="Cart">
            <Icon name="cart" />
            <span>Cart</span>
          </Link>
        </nav>
      </div>
      <div className="shop-menu" id="shop-menu">
        <div className="shell">
          <nav aria-label="Main navigation">
            <Link href="/shop">Shop</Link>
            {textures.map((name) => (
              <Link
                key={name}
                href={`/shop?${new URLSearchParams({ texture: name })}`}
              >
                {name}
              </Link>
            ))}
            <Link href="/services">Services</Link>
            <Link href="/contact" className="menu-only">
              Showrooms
            </Link>
          </nav>
          <div className="service-actions">
            <Link className="button secondary" href="/track">
              Track an order
            </Link>
            <Link className="button" href="/services">
              Request a service
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}
