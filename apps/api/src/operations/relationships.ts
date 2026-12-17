import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { manualChannels } from "@hair/shared";
import type { OfflineNoticeView } from "@hair/contracts";
import { Db } from "../db";
import {
  activeStaff,
  branch,
  contactSelect,
  contains,
  eligibleStaff,
  id,
  matchContact,
  missing,
  nameOrPhone,
  page,
  pageOf,
  scopedCustomer,
  type Staff,
  type Tx,
} from "./db-helpers";
import { verifiedBuyer } from "./buyer";
import * as input from "./input";
import { lockCustomer, simulate } from "./notifications";
import { tradeLinePrice } from "./trade-pricing";

const assignmentView = {
  id: true,
  userId: true,
  actorId: true,
  createdAt: true,
} as const;
const accountView = {
  id: true,
  customerId: true,
  businessName: true,
  status: true,
  priceListId: true,
  approvedAt: true,
  createdAt: true,
} as const;
const listView = {
  id: true,
  priceListId: true,
  minimumUnits: true,
  active: true,
  priceList: { select: { name: true, currency: true } },
} as const;

async function thread(tx: Tx, actor: Staff, threadId: string) {
  const result = await tx.conversation.findFirst({
    where: { id: id(threadId), branchId: branch(actor) },
  });
  if (!result) throw missing();
  return result;
}

@Injectable()
export class RelationshipService {
  constructor(@Inject(Db) private readonly db: Db) {}

  async customers(actor: Staff, query: unknown) {
    const { offset, limit, q } = input.parse(input.customerSearch, query);
    const where = {
      branches: { some: { branchId: branch(actor) } },
      ...(q ? { OR: nameOrPhone(q) } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.customer.findMany({
        where,
        select: contactSelect,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      }),
      this.db.customer.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  customer(actor: Staff, raw: unknown) {
    const c = input.parse(input.contact, raw);
    return this.db.$transaction((tx) =>
      matchContact(tx, branch(actor), c, { actor, source: "CRM" }),
    );
  }

  linkContact(actor: Staff, raw: unknown) {
    const { verificationMethod, evidence, ...c } = input.parse(
      input.linkContact,
      raw,
    );
    return this.db.$transaction((tx) =>
      matchContact(tx, branch(actor), c, {
        actor,
        source: "CRM",
        verification: { method: verificationMethod, evidence },
      }),
    );
  }

  async profile(actor: Staff, customerId: string) {
    const branchId = branch(actor);
    const c = await this.db.customer.findFirst({
      where: { id: id(customerId), branches: { some: { branchId } } },
      select: {
        ...contactSelect,
        addresses: { take: 30, orderBy: { createdAt: "desc" } },
        consents: {
          take: 100,
          orderBy: { sequence: "desc" },
          select: {
            channel: true,
            purpose: true,
            granted: true,
            createdAt: true,
          },
        },
        jobs: {
          where: { branchId },
          take: 50,
          orderBy: { createdAt: "desc" },
          select: { id: true, jobNumber: true, status: true },
        },
        orders: {
          where: { branchId },
          take: 50,
          orderBy: { createdAt: "desc" },
          select: { id: true, orderNumber: true, status: true },
        },
      },
    });
    if (!c) throw missing();
    return c;
  }

  async customerOrders(actor: Staff, customerId: string, query: unknown) {
    const { offset, limit, q } = input.parse(input.recordSearch, query);
    return this.db.$transaction(async (tx) => {
      await scopedCustomer(tx, actor, customerId);
      const where = {
        customerId,
        branchId: branch(actor),
        ...(q ? { orderNumber: contains(q) } : {}),
      };
      const rows = await tx.order.findMany({
        where,
        select: { id: true, orderNumber: true, status: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      });
      return pageOf(rows, await tx.order.count({ where }), offset, limit);
    });
  }

  async customerJobs(actor: Staff, customerId: string, query: unknown) {
    const { offset, limit, q } = input.parse(input.recordSearch, query);
    return this.db.$transaction(async (tx) => {
      await scopedCustomer(tx, actor, customerId);
      const where = {
        customerId,
        branchId: branch(actor),
        ...(q ? { jobNumber: contains(q) } : {}),
      };
      const rows = await tx.serviceJob.findMany({
        where,
        select: { id: true, jobNumber: true, status: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      });
      return pageOf(rows, await tx.serviceJob.count({ where }), offset, limit);
    });
  }

  address(actor: Staff, customerId: string, raw: unknown) {
    const d = input.parse(input.address, raw);
    return this.db.$transaction(async (tx) => {
      await scopedCustomer(tx, actor, customerId);
      return tx.customerAddress.create({ data: { ...d, customerId } });
    });
  }

  consent(actor: Staff, customerId: string, raw: unknown) {
    const d = input.parse(input.consent, raw);
    return this.db.$transaction(async (tx) => {
      await scopedCustomer(tx, actor, customerId);
      await lockCustomer(tx, customerId);
      return tx.customerConsent.create({
        data: { ...d, customerId, actorId: actor.id },
        select: {
          id: true,
          channel: true,
          purpose: true,
          granted: true,
          createdAt: true,
        },
      });
    });
  }

  async lists(actor: Staff, query: unknown) {
    const { offset, limit, q, id } = input.parse(input.tradeSearch, query);
    const where = {
      branchId: branch(actor),
      active: true,
      ...(id ? { id } : {}),
      ...(q ? { priceList: { name: contains(q) } } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.tradePriceList.findMany({
        where,
        orderBy: [{ priceList: { name: "asc" } }, { id: "asc" }],
        select: listView,
        skip: offset,
        take: limit + 1,
      }),
      this.db.tradePriceList.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  async baseLists(actor: Staff, query: unknown) {
    const { offset, limit, q, id } = input.parse(input.tradeSearch, query);
    const where = {
      active: true,
      currency: "KES",
      OR: [
        { tradeLists: { none: {} } },
        { tradeLists: { some: { branchId: branch(actor) } } },
      ],
      ...(id ? { id } : {}),
      ...(q ? { name: contains(q) } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.priceList.findMany({
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
        select: {
          id: true,
          name: true,
          currency: true,
          items: {
            take: 100,
            orderBy: { variantId: "asc" },
            select: {
              variantId: true,
              price: true,
              minimumQuantity: true,
              currency: true,
              variant: {
                select: { sku: true, product: { select: { name: true } } },
              },
            },
          },
        },
      }),
      this.db.priceList.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  createBaseList(actor: Staff, raw: unknown) {
    const d = input.parse(input.basePriceList, raw);
    return this.db.$transaction(async (tx) => {
      const count = await tx.productVariant.count({
        where: {
          id: { in: d.items.map((i) => i.variantId) },
          active: true,
          currency: d.currency,
          product: { archived: false },
        },
      });
      if (count !== d.items.length) throw missing();
      const list = await tx.priceList.create({
        data: {
          name: d.name,
          currency: d.currency,
          items: {
            create: d.items.map((i) => ({ ...i, currency: d.currency })),
          },
          tradeLists: {
            create: { branchId: branch(actor), minimumUnits: 1, active: false },
          },
        },
        select: {
          id: true,
          name: true,
          currency: true,
          items: {
            select: {
              variantId: true,
              price: true,
              minimumQuantity: true,
              currency: true,
            },
          },
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "trade.base-prices.created",
          entityType: "PriceList",
          entityId: list.id,
          details: { lines: d.items.length },
        },
      });
      return list;
    });
  }

  list(actor: Staff, raw: unknown) {
    const d = input.parse(input.priceList, raw);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PriceList" WHERE id=${d.priceListId}::uuid FOR UPDATE`;
      const base = await tx.priceList.findFirst({
        where: {
          id: d.priceListId,
          active: true,
          currency: "KES",
          OR: [
            { tradeLists: { none: {} } },
            { tradeLists: { some: { branchId: branch(actor) } } },
          ],
        },
        select: { id: true },
      });
      if (!base) throw missing();
      const existing = await tx.tradePriceList.findUnique({
        where: {
          branchId_priceListId: {
            branchId: branch(actor),
            priceListId: d.priceListId,
          },
        },
      });
      if (existing?.active && existing.minimumUnits !== d.minimumUnits)
        throw new ConflictException("Cannot overwrite an active price list");
      if (existing?.active)
        return tx.tradePriceList.findUniqueOrThrow({
          where: { id: existing.id },
          select: listView,
        });
      const list = existing
        ? await tx.tradePriceList.update({
            where: { id: existing.id },
            data: { active: true, minimumUnits: d.minimumUnits },
            select: listView,
          })
        : await tx.tradePriceList.create({
            data: { ...d, branchId: branch(actor) },
            select: listView,
          });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "trade.price-list.assigned",
          entityType: "TradePriceList",
          entityId: list.id,
        },
      });
      return list;
    });
  }

  async accounts(actor: Staff, query: unknown) {
    const { offset, limit, q, id } = input.parse(input.tradeSearch, query);
    const where = {
      priceList: { branchId: branch(actor) },
      ...(id ? { id } : {}),
      ...(q
        ? {
            OR: [
              { businessName: contains(q) },
              { customer: { OR: nameOrPhone(q) } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.tradeAccount.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: {
          ...accountView,
          customer: { select: { name: true, phone: true } },
          priceList: {
            select: {
              minimumUnits: true,
              priceList: { select: { name: true } },
            },
          },
        },
        skip: offset,
        take: limit + 1,
      }),
      this.db.tradeAccount.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  account(actor: Staff, raw: unknown) {
    const d = input.parse(input.account, raw);
    return this.db.$transaction(async (tx) => {
      await scopedCustomer(tx, actor, d.customerId);
      if (
        !(await tx.tradePriceList.findFirst({
          where: { id: d.priceListId, branchId: branch(actor), active: true },
        }))
      )
        throw missing();
      return tx.tradeAccount.create({ data: d, select: accountView });
    });
  }

  setAccount(actor: Staff, accountId: string, raw: unknown) {
    const d = input.parse(input.accountStatus, raw);
    return this.db.$transaction(async (tx) => {
      const a = await tx.tradeAccount.findFirst({
        where: { id: id(accountId), priceList: { branchId: branch(actor) } },
      });
      if (!a) throw missing();
      await lockCustomer(tx, a.customerId);
      if (
        d.status === "APPROVED" &&
        (await tx.tradeAccount.findFirst({
          where: {
            customerId: a.customerId,
            priceList: { branchId: branch(actor) },
            status: "APPROVED",
            NOT: { id: accountId },
          },
        }))
      )
        throw new ConflictException(
          "Another trade account is already approved for this branch",
        );
      const result = await tx.tradeAccount.update({
        where: { id: accountId },
        data: {
          status: d.status,
          approverId: actor.id,
          approvedAt: d.status === "APPROVED" ? new Date() : null,
        },
        select: accountView,
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: `trade.account.${d.status.toLowerCase()}`,
          entityType: "TradeAccount",
          entityId: a.id,
        },
      });
      return result;
    });
  }

  price(actor: Staff, customerId: string, variantId: string, quantity: string) {
    return this.db.$transaction(async (tx) => {
      await scopedCustomer(tx, actor, customerId);
      return tradeLinePrice(
        tx,
        customerId,
        variantId,
        Number(quantity),
        branch(actor),
      );
    });
  }

  buyerPrice(
    token: string,
    branchId: string,
    variantId: string,
    quantity: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const customer = await verifiedBuyer(tx, token);
      return tradeLinePrice(
        tx,
        customer.id,
        variantId,
        Number(quantity),
        id(branchId),
      );
    });
  }

  credit() {
    return {
      enabled: false,
      reason: "No approved credit policy; credit sales are disabled",
    };
  }

  async threads(actor: Staff, query: unknown) {
    const { offset, limit, q } = input.parse(input.recordSearch, query);
    const where = {
      branchId: branch(actor),
      ...(q ? { customer: { OR: nameOrPhone(q) } } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.conversation.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
        select: {
          id: true,
          channel: true,
          customerId: true,
          customer: { select: contactSelect },
          assignments: {
            take: 1,
            orderBy: { sequence: "desc" },
            select: assignmentView,
          },
        },
      }),
      this.db.conversation.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  async assignees(actor: Staff, query: unknown) {
    return {
      items: await this.db.user.findMany({
        where: eligibleStaff(branch(actor), "communications.manage"),
        select: { id: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        ...page(query),
      }),
    };
  }

  openThread(actor: Staff, raw: unknown) {
    const { channel, ...c } = input.parse(input.openConversation, raw);
    return this.db.$transaction(async (tx) => {
      const branchId = branch(actor),
        customer = await matchContact(tx, branchId, c, {
          actor,
          source: "CONVERSATION",
        });
      const key = {
        branchId,
        customerId: customer.id,
        channel,
      };
      await tx.conversation.createMany({ data: [key], skipDuplicates: true });
      return tx.conversation.findUniqueOrThrow({
        where: { branchId_customerId_channel: key },
        select: { id: true, customerId: true, channel: true },
      });
    });
  }

  async conversation(actor: Staff, threadId: string) {
    const t = await this.db.conversation.findFirst({
      where: { id: id(threadId), branchId: branch(actor) },
      select: {
        id: true,
        customer: { select: contactSelect },
        channel: true,
        assignments: {
          take: 100,
          orderBy: { sequence: "desc" },
          select: assignmentView,
        },
        messages: { take: 100, orderBy: { createdAt: "desc" } },
        touchpoints: { take: 100, orderBy: { createdAt: "desc" } },
      },
    });
    if (!t) throw missing();
    return t;
  }

  // Full note and link history is read a page at a time; the detail read above only carries the latest entries.
  async conversationMessages(actor: Staff, threadId: string, query: unknown) {
    const { offset, limit } = input.parse(input.recordSearch, query);
    return this.db.$transaction(async (tx) => {
      await thread(tx, actor, threadId);
      const where = { conversationId: threadId };
      const rows = await tx.conversationMessage.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      });
      return pageOf(
        rows,
        await tx.conversationMessage.count({ where }),
        offset,
        limit,
      );
    });
  }

  async conversationLinks(actor: Staff, threadId: string, query: unknown) {
    const { offset, limit } = input.parse(input.recordSearch, query);
    return this.db.$transaction(async (tx) => {
      await thread(tx, actor, threadId);
      const where = { conversationId: threadId };
      const rows = await tx.attributionTouchpoint.findMany({
        where,
        include: { order: { select: { id: true, orderNumber: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      });
      return pageOf(
        rows,
        await tx.attributionTouchpoint.count({ where }),
        offset,
        limit,
      );
    });
  }

  // Orders of the conversation's own customer in this branch, found by their HI- reference.
  async conversationOrders(actor: Staff, threadId: string, query: unknown) {
    const { offset, limit, q } = input.parse(input.recordSearch, query);
    return this.db.$transaction(async (tx) => {
      const conversation = await thread(tx, actor, threadId);
      const where = {
        customerId: conversation.customerId,
        branchId: branch(actor),
        ...(q ? { orderNumber: contains(q) } : {}),
      };
      const rows = await tx.order.findMany({
        where,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          createdAt: true,
          attributionTouchpoints: {
            where: { conversationId: threadId },
            select: { id: true },
            take: 1,
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      });
      return pageOf(
        rows.map(({ attributionTouchpoints, ...order }) => ({
          ...order,
          linked: attributionTouchpoints.length > 0,
        })),
        await tx.order.count({ where }),
        offset,
        limit,
      );
    });
  }

  assign(actor: Staff, threadId: string, raw: unknown) {
    const d = input.parse(input.assignment, raw);
    return this.db.$transaction(async (tx) => {
      await thread(tx, actor, threadId);
      await activeStaff(tx, d.userId, branch(actor), "communications.manage");
      return tx.conversationAssignment.create({
        data: { conversationId: threadId, userId: d.userId, actorId: actor.id },
        select: assignmentView,
      });
    });
  }

  message(actor: Staff, threadId: string, raw: unknown) {
    const d = input.parse(input.message, raw);
    return this.db.$transaction(async (tx) => {
      await thread(tx, actor, threadId);
      return tx.conversationMessage.create({
        data: { ...d, conversationId: threadId, actorId: actor.id },
      });
    });
  }

  link(actor: Staff, threadId: string, raw: unknown) {
    const d = input.parse(input.orderLink, raw);
    return this.db.$transaction(async (tx) => {
      const conversation = await thread(tx, actor, threadId);
      if (!input.isManualChannel(conversation.channel))
        throw new ConflictException(
          "Cannot attribute an unknown conversation channel",
        );
      const order = await tx.order.findFirst({
        where: {
          ...(d.orderId ? { id: d.orderId } : { orderNumber: d.orderNumber }),
          branchId: branch(actor),
          customerId: conversation.customerId,
        },
        select: { id: true },
      });
      if (!order) throw missing();
      const key = { conversationId: threadId, orderId: order.id };
      await tx.attributionTouchpoint.createMany({
        data: [
          {
            ...key,
            customerId: conversation.customerId,
            source: manualChannels[conversation.channel].toLowerCase(),
            medium: "staff-assisted",
            campaign: d.campaign,
            actorId: actor.id,
          },
        ],
        skipDuplicates: true,
      });
      const saved = await tx.attributionTouchpoint.findUniqueOrThrow({
        where: { conversationId_orderId: key },
      });
      if (saved.campaign !== (d.campaign ?? null))
        throw new ConflictException("Order attribution already recorded");
      return saved;
    });
  }

  template(actor: Staff, raw: unknown) {
    const d = input.parse(input.template, raw);
    return this.db.$transaction(async (tx) => {
      const template = await tx.notificationTemplate.create({
        data: { ...d, active: true },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "communications.simulation-template.created",
          entityType: "NotificationTemplate",
          entityId: template.id,
        },
      });
      return template;
    });
  }

  notify(actor: Staff, raw: unknown) {
    const d = input.parse(input.notification, raw);
    return this.db.$transaction(async (tx) => {
      await scopedCustomer(tx, actor, d.customerId);
      return simulate(
        tx,
        { customerId: d.customerId, branchId: branch(actor) },
        d.templateId,
        d.reference,
        actor.id,
      );
    });
  }

  async notices(
    actor: Staff,
    query: unknown,
  ): Promise<{ items: OfflineNoticeView[] }> {
    const { offset, limit, status } = input.parse(input.noticeList, query);
    const records = await this.db.notification.findMany({
      where: { branchId: branch(actor), status },
      skip: offset,
      take: limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        status: true,
        attempts: true,
        reasonCode: true,
        createdAt: true,
        nextAttemptAt: true,
        template: { select: { code: true, channel: true } },
        receipt: { select: { recordedAt: true } },
      },
    });
    return {
      items: records.map((n) => ({
        id: n.id,
        template: n.template.code,
        channel: n.template.channel,
        status: n.status,
        attempts: n.attempts,
        reasonCode: n.reasonCode,
        createdAt: n.createdAt.toISOString(),
        nextAttemptAt: n.nextAttemptAt?.toISOString() ?? null,
        recordedAt: n.receipt?.recordedAt.toISOString() ?? null,
      })),
    };
  }
}
