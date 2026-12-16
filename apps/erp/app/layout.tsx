import type { Metadata } from "next";
import { catalogueSnapshotDate } from "@hair/shared";
import "@fontsource-variable/manrope";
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
    default: "Staff workspace | Hair Innovate",
    template: "%s | Hair Innovate staff",
  },
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
export default function Layout({ children }: { children: React.ReactNode }) {
  const snapshot = catalogueSnapshotDate(process.env);
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {snapshot && (
          <p className="preview-banner" role="note">
            Catalogue preview: quantities are from the{" "}
            {new Intl.DateTimeFormat("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
              timeZone: "UTC",
            }).format(new Date(`${snapshot}T00:00:00Z`))}{" "}
            stock sheet, not live stock. Sales, payments and messages are tests
            only.
          </p>
        )}
        {children}
      </body>
    </html>
  );
}
