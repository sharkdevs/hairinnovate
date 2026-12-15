const sales = [
  "catalogue.read",
  "inventory.read",
  "orders.read",
  "sales.create",
  "customers.manage",
];
const inventory = [
  "catalogue.read",
  "inventory.read",
  "inventory.adjust",
  "inventory.receive",
  "inventory.transfer",
];
const manager = [
  ...sales,
  ...inventory,
  "catalogue.manage",
  "prices.edit",
  "cost.read",
  "discount.apply",
  "payments.refund",
  "orders.manage",
  "procurement.manage",
  "services.manage",
  "services.work",
  "communications.manage",
  "trade.manage",
  "reports.read",
  "audit.read",
];
export const roles: Record<string, string[]> = {
  admin: [
    ...new Set([
      ...manager,
      "users.manage",
      "credit.approve",
      "organisation.manage",
    ]),
  ],
  manager: [...new Set(manager)],
  sales,
  inventory,
  cashier: [
    "sales.create",
    "orders.read",
    "catalogue.read",
    "inventory.read",
    "customers.manage",
  ],
  technician: ["services.work"],
  reception: ["services.manage", "customers.manage", "communications.manage"],
  procurement: [
    "procurement.manage",
    "inventory.receive",
    "inventory.read",
    "cost.read",
    "catalogue.read",
  ],
  support: ["communications.manage", "customers.manage", "catalogue.read"],
};
