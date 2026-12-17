"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Suspense,
  use,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { refreshBagUnits, useBagUnits } from "./bag-count";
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

function TextureLinks({ textures }: { textures: Promise<string[]> }) {
  return use(textures).map((name) => (
    <Link key={name} href={`/shop?${new URLSearchParams({ texture: name })}`}>
      {name}
    </Link>
  ));
}

function cartLabel(units: number | null) {
  if (units === null) return "Cart";
  if (units === 0) return "Cart, empty";
  if (units > 99) return "Cart, 99+ pieces";
  return `Cart, ${units.toLocaleString("en-US")} ${units === 1 ? "piece" : "pieces"}`;
}

/** The bag's piece count, read after every page change and on return to the tab; it never holds up a page. */
function CartTool() {
  const units = useBagUnits();
  const pathname = usePathname();
  useEffect(() => {
    void refreshBagUnits();
  }, [pathname]);
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") void refreshBagUnits();
    };
    window.addEventListener("focus", again);
    window.addEventListener("pageshow", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      window.removeEventListener("pageshow", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, []);
  return (
    // "Cart" comes before the badge in the markup (the icon is moved up by CSS) so the visible words read
    // "Cart 1", which the spoken name "Cart, 1 piece" contains.
    <Link href="/cart" aria-label={cartLabel(units)} className="tool-cart">
      <span>Cart</span>{" "}
      <span className="bag-icon">
        <Icon name="cart" />
        {!!units && (
          <span className="bag-count" aria-hidden="true">
            {units > 99 ? "99+" : units}
          </span>
        )}
      </span>
    </Link>
  );
}

const plainClick = (e: globalThis.MouseEvent) =>
  !e.defaultPrevented &&
  e.button === 0 &&
  !e.metaKey &&
  !e.ctrlKey &&
  !e.shiftKey &&
  !e.altKey;

/**
 * The previous page stays in place while the next one loads. If that takes longer than a moment, a thin bar
 * under the header says the page is on its way, instead of blanking the content.
 */
function NavigationProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(timer.current);
    setPending(false);
  }, [pathname, search]);
  useEffect(() => {
    const begin = (url: URL) => {
      if (
        url.origin !== location.origin ||
        (url.pathname === location.pathname && url.search === location.search)
      )
        return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setPending(true);
        // Never leaves a bar behind a navigation that didn't happen.
        timer.current = setTimeout(() => setPending(false), 15000);
      }, 150);
    };
    const onClick = (e: globalThis.MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (
        !plainClick(e) ||
        !(link instanceof HTMLAnchorElement) ||
        (link.target && link.target !== "_self") ||
        link.hasAttribute("download")
      )
        return;
      begin(new URL(link.href, location.href));
    };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target;
      if (
        e.defaultPrevented ||
        !(form instanceof HTMLFormElement) ||
        form.method !== "get"
      )
        return;
      const url = new URL(form.action, location.href);
      url.search = new URLSearchParams(
        new FormData(form) as unknown as Record<string, string>,
      ).toString();
      begin(url);
    };
    // Capture phase: Next's Link and Form cancel the native event to navigate in place, before any bubbling listener.
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      clearTimeout(timer.current);
    };
  }, []);
  return (
    <div
      className="nav-progress"
      data-active={pending || undefined}
      aria-hidden="true"
    />
  );
}

export function ShopHeader({
  textures,
  notice = "Pilot preview: synthetic catalogue and test payments only",
}: {
  /** Streams in after the header, so a slow texture list never holds up the page. */
  textures: Promise<string[]>;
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
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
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
          <CartTool />
        </nav>
      </div>
      <div className="shop-menu" id="shop-menu">
        <div className="shell">
          <nav aria-label="Main navigation">
            <Link href="/shop">Shop</Link>
            <Suspense fallback={null}>
              <TextureLinks textures={textures} />
            </Suspense>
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
