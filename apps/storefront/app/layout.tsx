import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/open-sans/wght.css";
import "@fontsource-variable/montserrat/wght.css";
import { ShopHeader, Wordmark } from "@/components/shop-header";
import {
  sortedTextures,
  type TextureIndex,
} from "@/components/texture-studies";
import { api } from "@/lib/api";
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

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const textures = await api<TextureIndex>("store/textures").catch(() => null);
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <ShopHeader
          textures={sortedTextures(textures?.items ?? []).map((t) => t.name)}
        />
        <main id="main" className="shop-main">
          {children}
        </main>
        <footer className="shop-footer">
          <div className="shell">
            <div className="footer-brand">
              <Wordmark />
              <p>
                Showrooms in Nairobi and Mombasa.{" "}
                <Link href="/contact">Find us</Link>
              </p>
            </div>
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
            <p className="footer-note">
              Pilot preview: products, prices and stock are synthetic and
              checkout uses test payments only. Photos show illustrative models
              and styles, not stock items, staff or showrooms.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
