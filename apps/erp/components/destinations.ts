// The staff workspace's areas, tasks and record searches with the permission each needs. The desk
// layout filters them on the server with the signed-in principal, so the browser only ever receives
// what that account may open; every page still enforces its own permission.
export type IconKey =
  | "dashboard"
  | "catalogue"
  | "inventory"
  | "procurement"
  | "pos"
  | "orders"
  | "services"
  | "work"
  | "customers"
  | "trade"
  | "inbox"
  | "reports"
  | "team"
  | "audit"
  | "add"
  | "intake"
  | "categories"
  | "research"
  | "payments"
  | "notices"
  | "types";

export type Destination = {
  href: string;
  name: string;
  icon: IconKey;
  group: "Areas" | "Tasks";
  hint?: string;
};
export type RecordSearch = {
  label: string;
  path: string;
  param: string;
  icon: IconKey;
  /** Offer this search only for terms matching this pattern (source of a case-insensitive RegExp). */
  pattern?: string;
  /** References are stored upper case; send the typed term that way. */
  upper?: boolean;
};

type Need = string | string[];
const areas: [string, string, Need, IconKey][] = [
  ["/", "Dashboard", "", "dashboard"],
  ["/catalogue", "Catalogue", "catalogue.read", "catalogue"],
  ["/inventory", "Inventory", "inventory.read", "inventory"],
  ["/procurement", "Procurement", "procurement.manage", "procurement"],
  ["/pos", "Point of sale", "sales.create", "pos"],
  ["/orders", "Orders", "orders.read", "orders"],
  ["/services", "Services", "services.manage", "services"],
  ["/work", "My jobs", "services.work", "work"],
  ["/customers", "Customers", "customers.manage", "customers"],
  ["/trade", "Trade", "trade.manage", "trade"],
  ["/inbox", "Inbox", "communications.manage", "inbox"],
  ["/reports", "Reports", "reports.read", "reports"],
  ["/team", "Staff access", "users.manage", "team"],
  ["/audit", "Audit", "audit.read", "audit"],
];
const tasks: [string, string, Need, IconKey, string][] = [
  [
    "/pos",
    "Start a sale",
    ["sales.create", "catalogue.read", "inventory.read"],
    "pos",
    "Point of sale",
  ],
  [
    "/services/intake",
    "Record a service intake",
    "services.manage",
    "intake",
    "Services",
  ],
  [
    "/catalogue/new",
    "Add a product",
    ["catalogue.manage", "prices.edit"],
    "add",
    "Catalogue",
  ],
  [
    "/catalogue/categories",
    "Product categories",
    "catalogue.read",
    "categories",
    "Catalogue",
  ],
  [
    "/catalogue/research",
    "Catalogue research leads",
    "catalogue.manage",
    "research",
    "Catalogue",
  ],
  ["/services/types", "Service types", "services.manage", "types", "Services"],
  [
    "/reports/payments",
    "Payment review",
    ["orders.read", "reports.read"],
    "payments",
    "Reports",
  ],
  [
    "/inbox/notices",
    "Offline notices",
    "communications.manage",
    "notices",
    "Inbox",
  ],
];
const searches: (RecordSearch & { need: Need })[] = [
  {
    label: "Orders with reference",
    path: "/orders",
    param: "reference",
    icon: "orders",
    need: "orders.read",
    pattern: "^(HI|RCT)-",
    upper: true,
  },
  {
    label: "Products",
    path: "/catalogue",
    param: "q",
    icon: "catalogue",
    need: "catalogue.read",
  },
  {
    label: "Customers",
    path: "/customers",
    param: "q",
    icon: "customers",
    need: "customers.manage",
  },
  {
    label: "Service requests",
    path: "/services",
    param: "rq",
    icon: "services",
    need: "services.manage",
  },
  {
    label: "Job cards",
    path: "/services",
    param: "jq",
    icon: "work",
    need: "services.manage",
  },
  {
    label: "Inbox contacts",
    path: "/inbox",
    param: "q",
    icon: "inbox",
    need: "communications.manage",
  },
  {
    label: "Trade accounts",
    path: "/trade",
    param: "aq",
    icon: "trade",
    need: "trade.manage",
  },
  {
    label: "Branch staff",
    path: "/team",
    param: "q",
    icon: "team",
    need: "users.manage",
  },
  {
    label: "Audit events",
    path: "/audit",
    param: "q",
    icon: "audit",
    need: "audit.read",
  },
];

/** The first task an account can do, offered beside the branch name. */
const primary: [Need, string, string, IconKey][] = [
  [
    ["sales.create", "catalogue.read", "inventory.read"],
    "/pos",
    "New sale",
    "pos",
  ],
  ["services.manage", "/services/intake", "New intake", "intake"],
  [["catalogue.manage", "prices.edit"], "/catalogue/new", "New product", "add"],
];

const roleNames: Record<string, string> = {
  admin: "Administrator",
  manager: "Branch manager",
  sales: "Sales",
  inventory: "Inventory officer",
  cashier: "Cashier",
  technician: "Technician",
  reception: "Reception",
  procurement: "Procurement",
  support: "Customer support",
};
export function roleLabel(codes: readonly string[] | undefined) {
  return (codes ?? [])
    .map((c) => roleNames[c] ?? c.charAt(0).toUpperCase() + c.slice(1))
    .join(", ");
}

export function destinationsFor(can: (permission: string) => boolean) {
  const allowed = (need: Need) => [need].flat().every((p) => !p || can(p));
  return {
    links: areas
      .filter(([, , need]) => allowed(need))
      .map(([href, name, , icon]) => ({ href, name, icon })),
    destinations: [
      ...areas
        .filter(([, , need]) => allowed(need))
        .map(([href, name, , icon]): Destination => ({
          href,
          name,
          icon,
          group: "Areas",
        })),
      ...tasks
        .filter(([, , need]) => allowed(need))
        .map(([href, name, , icon, hint]): Destination => ({
          href,
          name,
          icon,
          group: "Tasks",
          hint,
        })),
    ],
    searches: searches
      .filter((s) => allowed(s.need))
      .map(({ label, path, param, icon, pattern, upper }): RecordSearch => ({
        label,
        path,
        param,
        icon,
        pattern,
        upper,
      })),
    action: primary
      .filter(([need]) => allowed(need))
      .map(([, href, name, icon]) => ({ href, name, icon }))[0],
  };
}
