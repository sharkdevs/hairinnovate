import type { CommerceLine } from "./index";

export interface BuyerAccount {
  id: string;
  name: string;
  phone: string;
  /** Contact review precondition, never a substitute for a buyer session. */
  accountKey: string;
}

export interface BuyerOrders {
  items: {
    orderNumber: string;
    channel: "ONLINE" | "TRADE";
    createdAt: string;
    status: string;
    paymentStatus: string;
    currency: string;
    total: string;
    items: CommerceLine[];
  }[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}
