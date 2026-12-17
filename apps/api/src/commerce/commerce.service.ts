import type { CounterReceipt } from "@hair/contracts/counter";
import type { BuyerAccount, BuyerOrders } from "@hair/contracts/account";
import { buyerSettingsEnabled } from "@hair/config";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { createHmac } from "node:crypto";
import { type PrismaClient } from "@prisma/client";
import { Db } from "../db";
import { verifiedBuyer } from "../operations/buyer";
import { pageOf } from "../operations/db-helpers";
import { buyerSettings, changeBuyerSettings } from "./buyer-settings";
import { staffAttribution } from "./campaign";
import {
  addCartItem,
  cartUnitCount,
  changeCartOption,
  newCart,
  placeOrder,
  repeatSelection,
  setCartItem,
  viewCart,
} from "./checkout";
import * as dto from "./input";
import { purchasedSelection } from "./line-selection";
import { cancelUnpaid, initiateTest, verifiedCallback } from "./payments";
import { addTender, quoteSale, sell } from "./pos";
import { decideReturn, requestReturn } from "./refunds";
import { branchOverview, salesReport } from "./reports";
import { canAdvance, capabilityHash, fingerprint } from "./rules";
import {
  audit,
  commerceTx,
  conflict,
  fixed,
  guestOrder,
  missing,
  once,
  requireStaff,
  scopedOrder,
  state,
  summary,
  type Staff,
} from "./shared";

@Injectable()
export class CommerceService {
  constructor(@Inject(Db) private readonly db: PrismaClient) {}

  createCart(body: unknown) {
    dto.read(dto.empty, body);
    return commerceTx(this.db, newCart);
  }
  cart(id: string, token: string | undefined) {
    return commerceTx(this.db, (tx) =>
      viewCart(tx, dto.read(dto.uuid, id), token),
    );
  }
  tradeCart(id: string, token: string | undefined, buyerToken: string) {
    return commerceTx(this.db, async (tx) => {
      const buyer = await verifiedBuyer(tx, buyerToken);
      return viewCart(tx, dto.read(dto.uuid, id), token, buyer.id);
    });
  }
  setItem(id: string, token: string | undefined, body: unknown) {
    const data = dto.read(dto.cartItem, body);
    return commerceTx(this.db, (tx) =>
      setCartItem(tx, dto.read(dto.uuid, id), token, data),
    );
  }
  cartUnits(id: string, token: string | undefined) {
    return commerceTx(this.db, (tx) =>
      cartUnitCount(tx, dto.read(dto.uuid, id), token),
    );
  }
  addItem(id: string, token: string | undefined, body: unknown) {
    const data = dto.read(dto.cartAddition, body);
    return commerceTx(this.db, (tx) =>
      addCartItem(tx, dto.read(dto.uuid, id), token, data),
    );
  }
  changeOption(id: string, token: string | undefined, body: unknown) {
    const data = dto.read(dto.cartOptionChange, body);
    return commerceTx(this.db, (tx) =>
      changeCartOption(tx, dto.read(dto.uuid, id), token, data),
    );
  }
  checkout(token: string | undefined, key: string | undefined, body: unknown) {
    const data = dto.read(dto.checkout, body);
    return commerceTx(this.db, (tx) => placeOrder(tx, token, key, data));
  }
  checkoutTrade(
    token: string | undefined,
    buyerToken: string,
    key: string | undefined,
    body: unknown,
  ) {
    const data = dto.read(dto.tradeCheckout, body);
    return commerceTx(this.db, async (tx) => {
      const { id, name, phone } = await verifiedBuyer(tx, buyerToken);
      return placeOrder(
        tx,
        token,
        key,
        { ...data, customer: { name, phone } },
        { id, channel: "TRADE" },
      );
    });
  }
  account(token: string): Promise<BuyerAccount> {
    return commerceTx(this.db, async (tx) => {
      const buyer = await verifiedBuyer(tx, token);
      return {
        ...buyer,
        accountKey: fingerprint(buyer),
        settingsEnabled: buyerSettingsEnabled(process.env),
      };
    });
  }
  settings(token: string) {
    return commerceTx(this.db, (tx) => buyerSettings(tx, token), {
      isolationLevel: "RepeatableRead",
    });
  }
  changeSettings(token: string, key: string | undefined, body: unknown) {
    return commerceTx(this.db, (tx) =>
      changeBuyerSettings(tx, token, key, body),
    );
  }
  checkoutAccount(
    token: string | undefined,
    buyerToken: string,
    key: string | undefined,
    body: unknown,
  ) {
    const { accountKey, ...data } = dto.read(dto.accountCheckout, body);
    return commerceTx(this.db, async (tx) => {
      const { id, name, phone } = await verifiedBuyer(tx, buyerToken);
      return placeOrder(
        tx,
        token,
        key,
        { ...data, customer: { name, phone } },
        { id, channel: "ONLINE", accountKey },
      );
    });
  }
  buyerOrders(token: string, query: unknown): Promise<BuyerOrders> {
    const { offset, limit } = dto.read(dto.buyerOrderPage, query);
    return commerceTx(
      this.db,
      async (tx) => {
        const buyer = await verifiedBuyer(tx, token);
        const where = { verifiedBuyerId: buyer.id };
        const rows = await tx.order.findMany({
          where,
          skip: offset,
          take: limit + 1,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            orderNumber: true,
            channel: true,
            status: true,
            paymentStatus: true,
            createdAt: true,
            currency: true,
            total: true,
            items: {
              orderBy: { sku: "asc" },
              select: {
                variantId: true,
                quantity: true,
                sku: true,
                selection: true,
                unitPrice: true,
                lineTotal: true,
              },
            },
          },
        });
        return pageOf(
          rows.map((row): BuyerOrders["items"][number] => {
            if (row.channel === "POS") throw missing();
            return {
              ...row,
              channel: row.channel,
              createdAt: row.createdAt.toISOString(),
              total: fixed(row.total),
              items: row.items.map((i) => ({
                ...i,
                selection: purchasedSelection(i.selection),
                unitPrice: fixed(i.unitPrice),
                lineTotal: fixed(i.lineTotal),
              })),
            };
          }),
          await tx.order.count({ where }),
          offset,
          limit,
        );
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  orderAgain(
    buyerToken: string,
    token: string | undefined,
    command: string | undefined,
    body: unknown,
  ) {
    const { cartId, orderNumber } = dto.read(dto.orderAgain, body);
    const key = dto.read(dto.uuid, command);
    if (!!cartId !== (token !== undefined))
      throw new BadRequestException(
        "Supply both cart id and token, or neither",
      );
    return commerceTx(this.db, async (tx) => {
      const buyer = await verifiedBuyer(tx, buyerToken);
      // A lost new-cart response can be recovered by the same session without persisting its secret.
      const cartToken =
        token ??
        createHmac("sha256", buyerToken)
          .update(`reorder:${key}`)
          .digest("base64url");
      const { id } = await once(
        tx,
        `reorder:${buyer.id}`,
        key,
        { cartId, orderNumber, tokenHash: capabilityHash(cartToken) },
        async () => {
          const id =
            cartId ??
            (
              await tx.cart.create({
                data: { tokenHash: capabilityHash(cartToken) },
                select: { id: true },
              })
            ).id;
          await repeatSelection(tx, buyer.id, orderNumber, id, cartToken);
          return { id };
        },
      );
      return { id, ...(cartId ? {} : { cartToken }) };
    });
  }
  async lookup(number: string, token: string | undefined) {
    const orderNumber = dto.read(dto.orderNumber, number);
    return commerceTx(
      this.db,
      async (tx) => {
        const order = await guestOrder(tx, orderNumber, token);
        const [items, history, fulfilment] = await Promise.all([
          tx.orderItem.findMany({
            where: { orderId: order.id },
            orderBy: { sku: "asc" },
            select: {
              variantId: true,
              sku: true,
              selection: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
            },
          }),
          tx.orderStatusHistory.findMany({
            where: { orderId: order.id },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { toStatus: true, createdAt: true },
          }),
          tx.fulfilment.findUnique({
            where: { orderId: order.id },
            select: { method: true },
          }),
        ]);
        return {
          orderNumber,
          status: order.status,
          paymentStatus: order.paymentStatus,
          currency: order.currency,
          total: fixed(order.total),
          subtotal: fixed(order.subtotal),
          deliveryFee: fixed(order.deliveryFee),
          paid: fixed(order.paid),
          refunded: fixed(order.refunded),
          balance: summary(order).balance,
          fulfilmentMethod: fulfilment?.method,
          expiresAt: order.expiresAt?.toISOString() ?? null,
          items: items.map((i) => ({
            ...i,
            selection: purchasedSelection(i.selection),
            unitPrice: fixed(i.unitPrice),
            lineTotal: fixed(i.lineTotal),
          })),
          history: history.map((h) => ({
            status: h.toStatus,
            createdAt: h.createdAt.toISOString(),
          })),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  initiate(token: string | undefined, key: string | undefined, body: unknown) {
    const { orderNumber } = dto.read(dto.initiation, body);
    return commerceTx(this.db, (tx) =>
      initiateTest(tx, orderNumber, token, key),
    );
  }
  callback(provider: string, signature: string | undefined, body: unknown) {
    return verifiedCallback(
      this.db,
      provider,
      signature,
      dto.read(dto.callback, body),
    );
  }
  posQuote(actor: Staff, body: unknown) {
    const data = dto.read(dto.saleQuote, body);
    return commerceTx(this.db, (tx) => quoteSale(tx, actor, data), {
      isolationLevel: "RepeatableRead",
    });
  }
  pos(actor: Staff, key: string | undefined, body: unknown) {
    const data = dto.read(dto.sale, body);
    return commerceTx(this.db, (tx) => sell(tx, actor, key, data));
  }
  tender(actor: Staff, id: string, key: string | undefined, body: unknown) {
    const data = dto.read(dto.tender, body);
    return commerceTx(this.db, (tx) =>
      addTender(tx, actor, dto.read(dto.uuid, id), key, data),
    );
  }
  async list(actor: Staff, query: unknown) {
    const branchId = requireStaff(actor, "orders.read");
    const { offset, limit, status, reference } = dto.read(dto.list, query);
    const exact = reference?.replace(
      /^(hi|rct)-([a-f0-9]{24})$/i,
      (_, prefix: string, suffix: string) =>
        `${prefix.toUpperCase()}-${suffix.toLowerCase()}`,
    );
    const rows = await this.db.order.findMany({
      where: {
        branchId,
        status,
        ...(exact && {
          OR: [{ orderNumber: exact }, { receipt: { receiptNumber: exact } }],
        }),
      },
      include: { receipt: { select: { receiptNumber: true } } },
      skip: offset,
      take: limit + 1,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return {
      items: rows.slice(0, limit).map((row) => ({
        ...summary(row),
        receiptNumber: row.receipt?.receiptNumber ?? null,
        expiresAt: row.expiresAt?.toISOString() ?? null,
      })),
      nextOffset: rows.length > limit ? offset + limit : null,
    };
  }
  async detail(actor: Staff, id: string) {
    const order = await this.db.order.findFirst({
      where: {
        id: dto.read(dto.uuid, id),
        branchId: requireStaff(actor, "orders.read"),
      },
      include: {
        items: { orderBy: { sku: "asc" } },
        fulfilment: { include: { shipment: { include: { events: true } } } },
        receipt: true,
        history: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        payments: {
          orderBy: { createdAt: "asc" },
          include: { refunds: { include: { returns: true } } },
        },
      },
    });
    if (!order) throw missing();
    return {
      ...summary(order),
      subtotal: fixed(order.subtotal),
      discount: fixed(order.discountTotal),
      deliveryFee: fixed(order.deliveryFee),
      tax: order.taxTotal === null ? null : fixed(order.taxTotal),
      expiresAt: order.expiresAt?.toISOString() ?? null,
      attribution: staffAttribution(order),
      customerId: order.customerId,
      contactName: order.contactName,
      contactPhone: order.contactPhone,
      locationId: order.locationId,
      fulfilment: order.fulfilment,
      history: order.history,
      receipt: order.receipt,
      items: order.items.map((i) => ({
        id: i.id,
        variantId: i.variantId,
        sku: i.sku,
        selection: purchasedSelection(i.selection),
        quantity: i.quantity,
        unitPrice: fixed(i.unitPrice),
        lineTotal: fixed(i.lineTotal),
      })),
      payments: order.payments.map((p) => ({
        id: p.id,
        method: p.method,
        status: p.status,
        amount: fixed(p.amount),
        currency: p.currency,
        captured: fixed(p.captured),
        refunded: fixed(p.refunded),
        refunds: p.refunds,
      })),
    };
  }
  receipt(actor: Staff, id: string): Promise<CounterReceipt> {
    const branchId = requireStaff(actor, "orders.read");
    const orderId = dto.read(dto.uuid, id);
    return commerceTx(
      this.db,
      async (tx) => {
        const receipt = await tx.saleReceipt.findFirst({
          where: { orderId, order: { branchId } },
          select: {
            receiptNumber: true,
            issuedAt: true,
            currency: true,
            amountPaid: true,
            balance: true,
            order: {
              select: {
                orderNumber: true,
                subtotal: true,
                discountTotal: true,
                total: true,
                paid: true,
                refunded: true,
                items: {
                  orderBy: { sku: "asc" },
                  select: {
                    sku: true,
                    selection: true,
                    quantity: true,
                    unitPrice: true,
                    lineTotal: true,
                  },
                },
              },
            },
          },
        });
        if (!receipt) throw missing();
        const { order } = receipt;
        return {
          original: {
            receiptNumber: receipt.receiptNumber,
            orderNumber: order.orderNumber,
            issuedAt: receipt.issuedAt.toISOString(),
            currency: receipt.currency,
            items: order.items.map((item) => {
              const selection = purchasedSelection(item.selection);
              return {
                name: selection?.name ?? null,
                attributes: selection?.attributes ?? {},
                sku: item.sku,
                quantity: item.quantity,
                unitPrice: fixed(item.unitPrice),
                lineTotal: fixed(item.lineTotal),
              };
            }),
            subtotal: fixed(order.subtotal),
            discount: fixed(order.discountTotal),
            total: fixed(order.total),
            amountPaid: fixed(receipt.amountPaid),
            balance: fixed(receipt.balance),
          },
          current: {
            laterPayments: fixed(order.paid.minus(receipt.amountPaid)),
            refunded: fixed(order.refunded),
            balance: fixed(order.total.minus(order.paid)),
          },
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  advance(actor: Staff, id: string, key: string | undefined, body: unknown) {
    requireStaff(actor, "orders.manage");
    const data = dto.read(dto.advance, body);
    return commerceTx(this.db, async (tx) => {
      const order = await scopedOrder(tx, actor, dto.read(dto.uuid, id));
      return once(tx, `status:${actor.id}:${id}`, key, data, async () => {
        const fulfilment = await tx.fulfilment.findUnique({
          where: { orderId: id },
          include: { shipment: true },
        });
        if (
          !fulfilment ||
          !order.cartId ||
          !canAdvance(order.status, data.status, fulfilment.method)
        ) {
          throw conflict("Invalid order transition");
        }
        if (data.status === "CANCELLED")
          await cancelUnpaid(tx, order, false, actor.id, data.reason);
        else {
          if (
            order.paymentStatus !== "SUCCEEDED" ||
            (await tx.refund.count({
              where: { payment: { orderId: id }, status: "REQUESTED" },
            }))
          ) {
            throw conflict("Payment must be settled before fulfilment");
          }
          await state(tx, order, data.status, actor.id, data.reason);
          if (data.status === "SHIPPED")
            await tx.shipment.create({
              data: {
                fulfilmentId: fulfilment.id,
                events: { create: { status: "SHIPPED", actorId: actor.id } },
              },
            });
          if (data.status === "COMPLETED" && fulfilment.method === "DELIVERY") {
            if (!fulfilment.shipment) throw conflict("Shipment not recorded");
            await tx.deliveryEvent.create({
              data: {
                shipmentId: fulfilment.shipment.id,
                status: "COMPLETED",
                actorId: actor.id,
              },
            });
          }
        }
        await audit(tx, actor.id, "ORDER_STATUS_CHANGED", "Order", id, {
          from: order.status,
          to: data.status,
        });
        return summary(await tx.order.findUniqueOrThrow({ where: { id } }));
      });
    });
  }
  requestRefund(
    actor: Staff,
    paymentId: string,
    key: string | undefined,
    body: unknown,
  ) {
    const data = dto.read(dto.refund, body);
    return commerceTx(this.db, (tx) =>
      requestReturn(tx, actor, dto.read(dto.uuid, paymentId), key, data),
    );
  }
  decideRefund(
    actor: Staff,
    id: string,
    key: string | undefined,
    body: unknown,
  ) {
    const data = dto.read(dto.decision, body);
    return commerceTx(this.db, (tx) =>
      decideReturn(tx, actor, dto.read(dto.uuid, id), key, data),
    );
  }
  report(actor: Staff, query: unknown, costs = false) {
    return commerceTx(this.db, (tx) => salesReport(tx, actor, query, costs));
  }
  overview(actor: Staff, query: unknown) {
    return commerceTx(this.db, (tx) => branchOverview(tx, actor, query), {
      isolationLevel: "RepeatableRead",
    });
  }
  async csv(actor: Staff, query: unknown) {
    const result = await this.report(actor, query);
    const keys = [
      "currency",
      "channel",
      "orderCount",
      "gross",
      "paid",
      "refunded",
      "net",
      "collected",
      "balance",
      "reconciliationExceptions",
    ] as const;
    return (
      [
        keys.join(","),
        ...result.rows.map((row) => keys.map((k) => row[k]).join(",")),
      ].join("\r\n") + "\r\n"
    );
  }
}
