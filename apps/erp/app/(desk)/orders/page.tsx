import { statusLabel, localDate } from "@hair/ui";
import { call, requirePerm, seg, type List } from "@/lib/api";
import type { Params } from "@/lib/queue";
import { orderQuery, readOrderFilters, type RegisterSale } from "@/lib/orders";
import {
  ORDER_PAGE_SIZE,
  nairobiParts,
  orderTone,
  pageRange,
  paymentTone,
  type RegisterChip,
  type RegisterView,
} from "@/lib/order-display";
import { OrderRegister } from "@/components/order-register";
import { PageHead } from "@/components/sales-ui";

export default async function Orders({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await requirePerm("orders.read");
  const filters = readOrderFilters(await searchParams);
  const { reference, status, offset: n } = filters;
  const href = (offset: number) => {
    const query = orderQuery(filters, offset);
    return query ? `/orders?${query}` : "/orders";
  };
  const r = await call<List<RegisterSale> & { nextOffset: number | null }>(
    `admin/orders?${orderQuery(filters)}`,
  );
  // Removing one filter keeps the other and returns to the first page.
  const without = (key: "reference" | "status") => {
    const query = orderQuery({ ...filters, [key]: "" }, 0);
    return query ? `/orders?${query}` : "/orders";
  };
  const chips: RegisterChip[] = [];
  if (reference)
    chips.push({
      key: "reference",
      label: "Reference",
      value: reference,
      href: without("reference"),
    });
  if (status)
    chips.push({
      key: "status",
      label: "Status",
      value: statusLabel(status),
      href: without("status"),
    });
  const { page, from, to } = pageRange(n, r.items.length);
  const view: RegisterView = {
    rows: r.items.map((o) => ({
      id: o.id,
      href: `/orders/${seg(o.id)}`,
      orderNumber: o.orderNumber,
      receiptNumber: o.receiptNumber,
      channel: o.channel,
      status: o.status,
      statusTone: orderTone(o.status),
      holdEnds:
        o.status === "PENDING_PAYMENT" && o.expiresAt
          ? { iso: o.expiresAt, text: localDate(o.expiresAt) }
          : null,
      paymentStatus: o.paymentStatus,
      paymentTone: paymentTone(o.paymentStatus),
      currency: o.currency,
      total: o.total,
      paid: o.paid,
      balance: o.balance,
      createdAt: o.createdAt,
      ...nairobiParts(o.createdAt),
    })),
    reference,
    status,
    chips,
    clearHref: "/orders",
    filterKey: orderQuery(filters, 0),
    queryKey: orderQuery(filters),
    page,
    from,
    to,
    previousHref: n > 0 ? href(Math.max(0, n - ORDER_PAGE_SIZE)) : null,
    nextHref: r.nextOffset != null ? href(r.nextOffset) : null,
  };
  return (
    <div className="sx sx-orders">
      <PageHead title="Orders">
        Review branch orders, payments, receipts and fulfilment.
      </PageHead>
      <OrderRegister view={view} />
    </div>
  );
}
