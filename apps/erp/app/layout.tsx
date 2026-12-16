import type { Metadata } from "next";
import { catalogueSnapshotDate } from "@hair/shared";
import "./globals.css";
export const metadata: Metadata = {
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23282724'/%3E%3Ctext x='6' y='24' font-family='serif' font-size='25' fill='%23e9c98b'%3EH%3C/text%3E%3C/svg%3E",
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
