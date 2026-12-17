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
import { catalogueSnapshot } from "@/lib/data-mode";
import "./globals.css";

export const metadata: Metadata = {
  icons: {
    icon: [
      { url: "/brand/hair-innovate-icon.svg", type: "image/svg+xml" },
      { url: "/brand/icon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/brand/apple-touch-icon.png",
  },
  title: {
    default: "Human Hair Centre | Hair Innovate",
    template: "%s | Hair Innovate",
  },
};
export const dynamic = "force-dynamic";
// The header keeps a short texture list; the home rail and catalogue filter offer every texture.
const headerTextureLimit = 5;

export default function Layout({ children }: { children: React.ReactNode }) {
  // Not awaited: the header and page start streaming at once and the texture links follow.
  const textures = api<TextureIndex>("store/textures")
    .then((t) =>
      sortedTextures(t.items)
        .slice(0, headerTextureLimit)
        .map((texture) => texture.name),
    )
    .catch(() => [] as string[]);
  const snapshot = catalogueSnapshot();
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <ShopHeader
          textures={textures}
          notice={
            snapshot
              ? `Preview: ${snapshot.short} stock sheet, not live stock · test payments only`
              : undefined
          }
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
            {snapshot ? (
              <p className="footer-note">
                Preview: products and prices from Hair Innovate&rsquo;s{" "}
                {snapshot.label} stock sheet. Stock counts are from that date,
                not current availability, and checkout uses test payments only.
                Product pictures include photographs and style illustrations.
              </p>
            ) : (
              <p className="footer-note">
                Pilot preview: products, prices and stock are synthetic and
                checkout uses test payments only. Photos show illustrative
                models and styles, not stock items, staff or showrooms.
              </p>
            )}
          </div>
        </footer>
      </body>
    </html>
  );
}
