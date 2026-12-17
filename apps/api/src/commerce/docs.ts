import {
  listOf,
  moneySchema,
  objectOf,
  pagedOf,
  timestampSchema,
  uuidSchema,
} from "../openapi";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";

type Schema = SchemaObject;
const text = (description?: string): Schema => ({
  type: "string",
  ...(description ? { description } : {}),
});
const nullable = (schema: Schema): Schema => ({ ...schema, nullable: true });
const money = (description: string): Schema => ({
  ...moneySchema,
  description,
});

export const orderStatuses = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PROCESSING",
  "READY_FOR_PICKUP",
  "READY_FOR_DISPATCH",
  "SHIPPED",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
];
const paymentStatuses = [
  "UNPAID",
  "PENDING",
  "FAILED",
  "PARTIALLY_PAID",
  "SUCCEEDED",
  "CANCELLED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
];
const orderStatus: Schema = { type: "string", enum: orderStatuses };
const paymentStatus: Schema = { type: "string", enum: paymentStatuses };
const channel: Schema = {
  type: "string",
  enum: ["ONLINE", "POS", "TRADE"],
  description:
    "ONLINE = storefront, POS = branch counter, TRADE = trade buyer.",
};

export const selection = objectOf({
  name: text("Product name at the time."),
  attributes: {
    type: "object",
    additionalProperties: { type: "string" },
    example: { Texture: "Straight", Length: "18 inch" },
  },
  thumbnail: nullable(objectOf({ url: text(), alt: text() })),
});
const pricedLine = {
  variantId: uuidSchema,
  sku: text(),
  selection: nullable(selection),
  quantity: { type: "integer", minimum: 1 },
  unitPrice: money("Price per unit, two decimals."),
  lineTotal: money("unitPrice × quantity."),
} as const;
const tradeIssue = objectOf(
  {
    variantId: uuidSchema,
    sku: text(),
    selection: nullable(selection),
    quantity: { type: "integer" },
    reason: { type: "string", enum: ["BELOW_MINIMUM", "NO_TRADE_PRICE"] },
    minimum: { type: "integer" },
    unitPrice: money("The buyer's trade price."),
  },
  ["minimum", "unitPrice"],
  "A line the buyer's trade terms do not allow; `minimum` and `unitPrice` appear only for BELOW_MINIMUM.",
);
const cartContents = {
  id: uuidSchema,
  items: listOf(objectOf(pricedLine)),
  unavailableItems: listOf(
    objectOf({ variantId: uuidSchema, quantity: { type: "integer" } }),
  ),
  subtotal: money("Sum of line totals."),
  currency: text("Always KES in the pilot."),
} as const;
const checkoutOption = objectOf({
  fee: money("Fulfilment fee."),
  total: money("Basket subtotal plus fee."),
  key: text(
    "Review key (64 hex characters). Send it back as `reviewKey` at checkout so a price or stock change is never accepted silently.",
  ),
});
const lineChoice = objectOf(
  {
    variantId: uuidSchema,
    options: listOf(
      objectOf({
        id: uuidSchema,
        sku: text(),
        attributes: {
          type: "object",
          additionalProperties: { type: "string" },
          example: { Texture: "Straight", Length: "18 inch" },
        },
        price: money("Retail price per unit, two decimals."),
        currency: text("Always KES in the pilot."),
        available: {
          type: "integer",
          minimum: 0,
          description: "Advisory units sellable now.",
        },
      }),
    ),
  },
  [],
  "Every sellable option of a line's product, its own included, when there is more than one. Switch with `POST /carts/{id}/items/change`.",
);

export const cartCreated = objectOf({
  ...cartContents,
  cartToken: text(
    "Secret capability for this cart (43 URL-safe characters). Send it as `X-Cart-Token`; it is only returned now.",
  ),
});
export const cartUnits = objectOf(
  {
    units: {
      type: "integer",
      minimum: 0,
      description:
        "Pieces in the cart: the sum of every line's quantity, including lines no longer available.",
    },
    submitted: {
      type: "boolean",
      description: "True once an order exists for this cart.",
    },
  },
  [],
  "The cart's piece count for a header badge, read without pricing the lines.",
);
export const cartSetItem = objectOf(
  cartContents,
  [],
  "The cart after the change.",
);
export const cartView = objectOf(
  {
    ...cartContents,
    tradeIssues: listOf(tradeIssue),
    submitted: {
      type: "boolean",
      description:
        "True once an order exists for this cart (never says which order).",
    },
    stock: listOf(
      objectOf({
        variantId: uuidSchema,
        available: {
          type: "integer",
          minimum: 0,
          description:
            "Advisory units sellable now; checkout still reserves atomically.",
        },
      }),
    ),
    review: objectOf({
      PICKUP: checkoutOption,
      DELIVERY: nullable(checkoutOption),
    }),
    choices: {
      ...listOf(lineChoice),
      description: "Plain (retail) view only; absent from the trade view.",
    },
  },
  ["tradeIssues", "choices"],
);
export const checkoutPlaced = objectOf({
  orderNumber: text("Order reference, `HI-` followed by 24 hex characters."),
  status: orderStatus,
  paymentStatus,
  total: money("Order total."),
  currency: text(),
  lookupToken: text(
    "Secret capability for this order. Send it as `X-Order-Token` to look the order up or pay for it.",
  ),
});

export const account = objectOf({
  id: uuidSchema,
  name: text(),
  phone: text(),
  accountKey: text("Contact review precondition; not a credential."),
  settingsEnabled: {
    type: "boolean",
    description: "Self-service is available only in the synthetic pilot.",
  },
});
const marketingChoice = nullable({
  type: "boolean",
  description: "Null means no choice recorded. Only true is a grant.",
});
export const buyerSettings = objectOf({
  name: text(),
  phone: text("Read-only sign-in phone."),
  version: text("Precondition for a single correction or explicit choice."),
  marketing: objectOf({
    SMS: marketingChoice,
    WHATSAPP: marketingChoice,
    EMAIL: marketingChoice,
  }),
});
export const changeRecorded = objectOf({ recorded: { type: "boolean" } });
export const buyerOrders = pagedOf(
  objectOf({
    orderNumber: text(),
    channel: { type: "string", enum: ["ONLINE", "TRADE"] },
    status: orderStatus,
    paymentStatus,
    createdAt: timestampSchema,
    total: money("Original order total."),
    currency: text(),
    items: listOf(objectOf(pricedLine)),
  }),
);
export const reordered = objectOf(
  {
    id: uuidSchema,
    cartToken: text(
      "Secret cart capability, returned only for a newly created cart.",
    ),
  },
  ["cartToken"],
);
export const guestOrder = objectOf(
  {
    orderNumber: text(),
    status: orderStatus,
    paymentStatus,
    currency: text(),
    total: money("Order total."),
    subtotal: money("Items before fees."),
    deliveryFee: money("Delivery fee."),
    paid: money("Captured so far."),
    refunded: money("Refunded so far."),
    balance: money("Still to pay."),
    fulfilmentMethod: { type: "string", enum: ["PICKUP", "DELIVERY"] },
    expiresAt: nullable(timestampSchema),
    items: listOf(objectOf(pricedLine)),
    history: listOf(
      objectOf({ status: orderStatus, createdAt: timestampSchema }),
    ),
  },
  ["fulfilmentMethod"],
  "What the buyer who placed the order may see. No staff notes, contact details or costs.",
);
export const paymentInitiated = objectOf({
  paymentId: uuidSchema,
  attemptId: uuidSchema,
  status: {
    type: "string",
    enum: ["PENDING"],
    description: "The open attempt.",
  },
  amount: money("Amount due."),
  currency: text(),
});
export const callbackReceived = objectOf({
  received: { type: "boolean", enum: [true] },
});

export const orderSummary = objectOf({
  id: uuidSchema,
  orderNumber: text(),
  channel,
  status: orderStatus,
  paymentStatus,
  total: money("Order total."),
  paid: money("Captured so far."),
  refunded: money("Refunded so far."),
  balance: money("Outstanding balance; zero for a cancelled order."),
  currency: text(),
  createdAt: timestampSchema,
});
const summaryProperties = orderSummary.properties as Record<string, Schema>;
export const orderList = objectOf({
  items: listOf(
    objectOf({
      ...summaryProperties,
      receiptNumber: nullable(text("Present for branch sales.")),
      expiresAt: nullable(timestampSchema),
    }),
  ),
  nextOffset: nullable({
    type: "integer",
    description: "Offset of the next page, or null on the last page.",
  }),
});
export const posQuote = objectOf(
  {
    locationId: uuidSchema,
    currency: text(),
    items: listOf(
      objectOf({
        variantId: uuidSchema,
        sku: text(),
        quantity: { type: "integer" },
        unitPrice: money("Price per unit."),
        lineTotal: money("unitPrice × quantity."),
        available: {
          type: "integer",
          description: "Units available at the location.",
        },
      }),
    ),
    subtotal: money("Sum of line totals."),
    discount: money("Discount applied."),
    total: money("Amount due after discount."),
    tender: money("Cash tendered so far in this basket."),
    balance: money("Still to pay after the tender."),
    canSubmit: { type: "boolean" },
    issue: nullable(text("Why the basket cannot be submitted yet.")),
    pricingKey: text(
      "Send as `expectedPricing` when recording the sale so a price change is never accepted silently.",
    ),
  },
  [],
  "A priced basket; nothing is recorded.",
);
export const posSale = objectOf({
  ...summaryProperties,
  receiptNumber: text(),
  paymentId: uuidSchema,
});
export const posTender = objectOf({
  ...summaryProperties,
  paymentId: uuidSchema,
});

const record = (description: string): Schema => ({
  type: "object",
  additionalProperties: true,
  description,
});
export const orderDetail = objectOf(
  {
    ...summaryProperties,
    subtotal: money("Items before fees and discount."),
    discount: money("Discount applied."),
    deliveryFee: money("Delivery fee."),
    tax: nullable(money("Tax, when recorded.")),
    expiresAt: nullable(timestampSchema),
    attribution: record(
      "Campaign attribution captured at checkout: source, medium, campaign and any landing context.",
    ),
    customerId: nullable(uuidSchema),
    contactName: nullable(text()),
    contactPhone: nullable(text()),
    locationId: uuidSchema,
    fulfilment: nullable(
      record("Fulfilment method, address and any shipment with its events."),
    ),
    history: listOf(
      record(
        "Status change: fromStatus, toStatus, actorId, reason, createdAt.",
      ),
    ),
    receipt: nullable(
      record("Branch receipt: receiptNumber, amountPaid, balance, issuedAt."),
    ),
    items: listOf(objectOf({ id: uuidSchema, ...pricedLine }, [])),
    payments: listOf(
      objectOf({
        id: uuidSchema,
        method: { type: "string", example: "CASH" },
        status: text(),
        amount: money("Tender amount."),
        currency: text(),
        captured: money("Captured amount."),
        refunded: money("Refunded amount."),
        refunds: listOf(record("Refund requests and their return lines.")),
      }),
    ),
  },
  [],
  "Staff view of one order in the caller's branch.",
);
const receiptLine = objectOf({
  name: nullable(text()),
  attributes: { type: "object", additionalProperties: { type: "string" } },
  sku: text(),
  quantity: { type: "integer" },
  unitPrice: money("Price per unit."),
  lineTotal: money("unitPrice × quantity."),
});
export const receipt = objectOf({
  original: objectOf(
    {
      receiptNumber: text("`RCT-` followed by 24 hex characters."),
      orderNumber: text(),
      issuedAt: timestampSchema,
      currency: text(),
      items: listOf(receiptLine),
      subtotal: money("Items before discount."),
      discount: money("Discount applied."),
      total: money("Total due."),
      amountPaid: money("Paid when the receipt was issued."),
      balance: money("Owing when the receipt was issued."),
    },
    [],
    "The receipt exactly as issued; it never changes.",
  ),
  current: objectOf(
    {
      laterPayments: money("Paid since the receipt was issued."),
      refunded: money("Refunded so far."),
      balance: money("Owing now."),
    },
    [],
    "The order's position today.",
  ),
});
export const refundRequested = objectOf({
  id: uuidSchema,
  paymentId: uuidSchema,
  status: { type: "string", enum: ["REQUESTED"] },
  amount: money("Requested refund."),
  currency: text(),
});
export const refundDecided = objectOf({
  id: uuidSchema,
  status: { type: "string", enum: ["APPROVED", "REJECTED"] },
  paymentId: uuidSchema,
  amount: money("Refund amount."),
  currency: text(),
});

const reportRow = {
  currency: text(),
  channel,
  orderCount: { type: "integer" },
  gross: money("Order totals."),
  paid: money("Captured on the orders."),
  refunded: money("Approved refunds."),
  net: money("Order totals less approved refunds."),
  collected: money("Captured less refunded."),
  balance: money("Order totals less captured."),
  reconciliationExceptions: {
    type: "integer",
    description:
      "Orders whose totals, tenders, refunds or stock movements do not agree and need reconciling.",
  },
} as const;
const period = {
  from: timestampSchema,
  to: timestampSchema,
} as const;
export const salesReport = objectOf({
  ...period,
  basis: {
    type: "string",
    enum: ["ORDER_CREATED"],
    description:
      "Orders are grouped by creation time, not payment date. Pending and cancelled orders are excluded.",
  },
  rows: listOf(objectOf(reportRow)),
});
export const marginReport = objectOf({
  ...period,
  basis: { type: "string", enum: ["ORDER_CREATED"] },
  rows: listOf(
    objectOf({
      ...reportRow,
      cost: nullable(
        money("Stock cost of the goods sold; null when any cost is unknown."),
      ),
      margin: nullable(
        money(
          "Sales less discount less cost; null when cost is unknown or refunds exist.",
        ),
      ),
    }),
  ),
});
const amounts = {
  currency: text(),
  gross: money("Order totals."),
  collected: money("Captured less refunded."),
  refunded: money("Approved refunds."),
  balance: money("Order totals less captured."),
} as const;
export const overview = objectOf({
  ...period,
  basis: { type: "string", enum: ["ORDER_CREATED"] },
  rows: listOf(objectOf(reportRow)),
  attribution: listOf(
    objectOf({
      kind: { type: "string", enum: ["LANDING", "MANUAL"] },
      source: nullable(text()),
      campaign: nullable(text()),
      currency: text(),
      orderCount: { type: "integer" },
    }),
  ),
  daily: listOf(
    objectOf({
      date: text("Nairobi business date, YYYY-MM-DD."),
      ...amounts,
    }),
  ),
  previous: objectOf(
    {
      from: timestampSchema,
      to: timestampSchema,
      rows: listOf(objectOf(amounts)),
    },
    [],
    "Totals for the equally long interval just before this one.",
  ),
});
export const csv: Schema = {
  type: "string",
  description:
    "Header row then one row per currency and channel: currency, channel, orderCount, gross, paid, refunded, net, collected, balance, reconciliationExceptions.",
  example:
    "currency,channel,orderCount,gross,paid,refunded,net,collected,balance,reconciliationExceptions\r\n",
};
