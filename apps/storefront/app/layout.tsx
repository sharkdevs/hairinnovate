import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/studio-icons";
import "./globals.css";

export const metadata: Metadata = {
  icons: {
    icon: "/illustrations/atelier-mark.svg",
  },
  title: {
    default: "Human Hair Centre | Hair Innovate",
    template: "%s | Hair Innovate",
  },
};
export const dynamic = "force-dynamic";
function Wordmark() {
  return (
    <span className="wordmark">
      <img
        src="/illustrations/atelier-mark.svg"
        width="36"
        height="43"
        alt=""
      />
      <span>
        <strong>
          Hair Innovate<span aria-hidden="true">.</span>
        </strong>
        <small>Human Hair Centre</small>
      </span>
    </span>
  );
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="shop-header">
          <div className="studio-running">
            <div className="shell">
              <span>Hair &amp; texture studio</span>
              <span>
                Nairobi <i aria-hidden="true">/</i> Mombasa
              </span>
            </div>
          </div>
          <div className="mast shell">
            <Link className="home-link" href="/">
              <Wordmark />
            </Link>
            <form
              className="mast-search"
              action="/shop"
              role="search"
              aria-label="Catalogue search"
            >
              <label className="sr-only" htmlFor="mast-query">
                Search catalogue
              </label>
              <input
                id="mast-query"
                type="search"
                name="q"
                maxLength={100}
                placeholder="Search the collection"
              />
              <button type="submit" aria-label="Find products">
                <Icon name="search" />
              </button>
            </form>
            <nav aria-label="Main navigation">
              <Link href="/shop">Shop</Link>
              <Link href="/services">Services</Link>
              <Link href="/contact">Showrooms</Link>
            </nav>
            <Link className="bag" href="/cart">
              <Icon name="bag" />
              Shopping bag
            </Link>
          </div>
        </header>
        <main id="main" className="shop-main shell">
          {children}
        </main>
        <footer className="shop-footer">
          <div className="shell">
            <Wordmark />
            <nav aria-label="Customer links">
              <Link href="/account">Customer account</Link>
              <Link href="/shop">Catalogue</Link>
              <Link href="/services/status">Service updates</Link>
              <Link href="/track">Order updates</Link>
              <Link href="/contact">Contact &amp; showrooms</Link>
              <Link href="/about">About Hair Innovate</Link>
              <Link href="/guide">Shopping guide &amp; FAQs</Link>
              <Link href="/guide#pilot">Pilot data, returns &amp; terms</Link>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
