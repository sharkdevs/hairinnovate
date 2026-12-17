export type { OfflineNoticeView } from "./notices";
export type { BranchAuditEvent, BranchStaffMember } from "./administration";
export interface SimulatedWhatsAppEnquiry {
  eventId: string;
  phone: string;
  text: string;
}
export interface WhatsAppIntakeReceipt {
  conversationId: string;
  messageId: string;
}
export interface StaffPrincipal {
  id: string;
  email: string;
  name: string;
  branchId: string;
  /** Display only: the branch this account works in and its role codes; access uses permissions. */
  branchName: string;
  roles: string[];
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
export interface ProductSelection {
  name: string;
  attributes: RetailVariant["attributes"];
  thumbnail: RetailProduct["media"][number] | null;
}
export interface CommerceLine {
  variantId: string;
  sku: string;
  /** Null for orders placed before purchase descriptions were recorded. */
  selection: ProductSelection | null;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}
export interface CheckoutOption {
  key: string;
  fee: string;
  total: string;
}
export interface CheckoutReview {
  PICKUP: CheckoutOption;
  DELIVERY: CheckoutOption | null;
}
export type { CounterBasket, CounterQuote } from "./counter";
export type { CartLineChoice, CartStockLine, TradeLineIssue } from "./bag";
