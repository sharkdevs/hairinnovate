export interface StaffPrincipal {
  id: string;
  email: string;
  name: string;
  branchId: string;
  permissions: string[];
}
export interface Page<T> {
  items: T[];
  page: number;
  total: number;
}
export interface RetailVariant {
  id: string;
  sku: string;
  attributes: Record<string, string>;
  price: string;
  currency: string;
  available: number;
}
export interface RetailProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: { id: string; slug: string; name: string };
  media: { url: string; alt: string }[];
  variants: RetailVariant[];
}
