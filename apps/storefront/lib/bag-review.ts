import { canonicalPhone } from "@hair/shared";
import type {
  CartStockLine,
  CommerceLine,
  TradeLineIssue,
} from "@hair/contracts";

type BagLines = {
  items: Pick<CommerceLine, "variantId" | "sku" | "quantity">[];
  unavailableItems?: unknown[];
  tradeIssues?: Pick<TradeLineIssue, "variantId" | "sku" | "quantity">[];
  stock?: CartStockLine[];
};
export type StockIssue = {
  variantId: string;
  sku: string;
  quantity: number;
  available: number;
};

/** Lines asking for more units than the pilot location can sell now. Reports only; never edits the bag. */
export function stockIssues(bag: BagLines): StockIssue[] {
  const units = new Map(bag.stock?.map((s) => [s.variantId, s.available]));
  return [...bag.items, ...(bag.tradeIssues ?? [])].flatMap(
    ({ variantId, sku, quantity }) => {
      const available = units.get(variantId);
      return available !== undefined && quantity > available
        ? [{ variantId, sku, quantity, available }]
        : [];
    },
  );
}

export function needsAttention(bag: BagLines) {
  return (
    !!bag.unavailableItems?.length ||
    !!bag.tradeIssues?.length ||
    stockIssues(bag).length > 0
  );
}

export function stockMessage({ sku, quantity, available }: StockIssue) {
  return available < 1
    ? `${sku} is out of stock for pickup or delivery right now. Remove it to continue; the rest of your cart is kept.`
    : `Only ${available} of ${sku} can be ordered right now; your cart has ${quantity}. Choose ${available} or fewer, or remove it.`;
}

export type CheckoutField = "name" | "phone" | "method" | "address" | "confirm";
export type CheckoutValues = {
  name: string;
  phone: string;
  method: "PICKUP" | "DELIVERY";
  address: string;
};
export type CheckoutState = {
  error?: string;
  errors?: Partial<Record<CheckoutField, string>>;
  values?: CheckoutValues;
  /** This cart already has an order: only checking it remains, never placing one. */
  submitted?: boolean;
  /** The server rejected this attempt because the cart changed: reviewing it is the next step. */
  review?: boolean;
  /** Failed order checks from this form. */
  misses?: number;
  /** Checking can't help here; only tracking and assistance are offered. */
  closed?: boolean;
};

const field = (read: (key: string) => unknown, key: string) => {
  const value = read(key);
  return typeof value === "string" ? value.trim().slice(0, 2000) : "";
};

/** Server-side validation with one specific, correctable message per field. */
export function readCheckout(
  read: (key: string) => unknown,
  accountContact: boolean,
  check = false,
) {
  const values: CheckoutValues = {
    name: field(read, "name"),
    phone: field(read, "phone"),
    method: field(read, "method") === "DELIVERY" ? "DELIVERY" : "PICKUP",
    address: field(read, "address"),
  };
  const errors: CheckoutState["errors"] = {};
  if (!accountContact) {
    if (!values.name) errors.name = "Enter your full name.";
    else if (values.name.length > 120)
      errors.name = "Use 120 characters or fewer for your name.";
    if (!values.phone)
      errors.phone = "Enter a phone number, like 0712 345 678.";
    else if (values.phone.length > 32 || !canonicalPhone(values.phone))
      errors.phone =
        "Enter a valid Kenyan mobile number, like 0712 345 678 or +254 712 345 678.";
  }
  const method = field(read, "method");
  if (method !== "PICKUP" && method !== "DELIVERY")
    errors.method = check
      ? "Choose the pickup or delivery option you used."
      : "Choose pickup or delivery.";
  else if (method === "DELIVERY" && !field(read, "deliveryReviewKey"))
    errors.method = check
      ? "Delivery can’t be checked here. Use Track your order or contact the team."
      : "Delivery isn’t offered for this order. Choose pickup.";
  else if (method === "DELIVERY" && !values.address)
    errors.address = check
      ? "Enter the delivery address you used for this order."
      : "Enter a delivery address, or choose pickup.";
  else if (method === "DELIVERY" && values.address.length > 360)
    errors.address = "Shorten the delivery address to 360 characters or fewer.";
  if (!read("confirm"))
    errors.confirm = check
      ? "Confirm these are exactly the details you used for this cart’s order."
      : "Confirm the items, total and details for this test order.";
  return {
    values,
    errors,
    reviewKey: field(
      read,
      values.method === "DELIVERY" ? "deliveryReviewKey" : "pickupReviewKey",
    ),
  };
}
