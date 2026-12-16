import type { PrismaClient } from "@prisma/client";
import { expireCommerceOrders } from "./commerce/payments";
import { expireReservations } from "./inventory/ledger";
export { drainOfflineNotices } from "./operations/notice-delivery";
export async function sweepExpired(db: PrismaClient) {
  await expireCommerceOrders(db);
  await expireReservations(db);
}
