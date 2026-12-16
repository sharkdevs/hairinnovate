import "@/components/merchandise.css";
import "./catalogue.css";

export default function CatalogueLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="merch-catalogue">{children}</div>;
}
