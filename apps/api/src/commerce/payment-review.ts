import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Post,
  Query,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  PaymentReview,
  ReviewedPayment,
} from "@hair/contracts/payment-review";
import { paymentClosing, paymentLookup } from "@hair/validation";
import { Actor, Requires } from "../auth/access";
import { Db } from "../db";
import {
  Endpoint,
  listOf,
  moneySchema,
  objectOf,
  timestampSchema,
  uuidSchema,
} from "../openapi";
import { read, uuid } from "./input";
import { lateSuccessAction } from "./payments";
import {
  commerceTx,
  dbTime,
  fixed,
  missing,
  requireStaff,
  type Staff,
  type Tx,
} from "./shared";

const permissions = ["reports.read", "orders.read"];
const pageSize = 20;
const lateLimit = 50;
const methods = ["CASH", "TEST"];
function selection(
  take: number,
  where?: Prisma.PaymentAttemptWhereInput,
  skip = 0,
) {
  return {
    id: true,
    method: true,
    status: true,
    currency: true,
    amount: true,
    captured: true,
    refunded: true,
    createdAt: true,
    order: {
      select: { id: true, orderNumber: true, status: true, expiresAt: true },
    },
    attempts: {
      where,
      skip,
      take: take + 1,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        providerReference: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
      },
    },
  } satisfies Prisma.PaymentSelect;
}
type Reviewed = Prisma.PaymentGetPayload<{
  select: ReturnType<typeof selection>;
}>;
function project(
  p: Reviewed,
  limit: number,
  now: Date,
  late: Map<string, Date>,
): ReviewedPayment {
  return {
    paymentId: p.id,
    method: p.method,
    status: p.status,
    currency: p.currency,
    amount: fixed(p.amount),
    captured: fixed(p.captured),
    refunded: fixed(p.refunded),
    createdAt: p.createdAt.toISOString(),
    order: {
      ...p.order,
      expiresAt: p.order.expiresAt?.toISOString() ?? null,
      deadlinePassed: p.order.expiresAt !== null && p.order.expiresAt <= now,
    },
    attempts: p.attempts.slice(0, limit).map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
      resolvedAt: a.resolvedAt?.toISOString() ?? null,
      lateSuccessAt: late.get(a.id)?.toISOString() ?? null,
    })),
    hasMoreAttempts: p.attempts.length > limit,
  };
}

// Only the first receipt time is projected; the stored evidence detail stays internal.
async function lateSuccesses(tx: Tx, payments: Reviewed[]) {
  const ids = payments.flatMap((p) => p.attempts.map((a) => a.id));
  const rows = ids.length
    ? await tx.auditEvent.findMany({
        where: {
          action: lateSuccessAction,
          entityType: "PaymentAttempt",
          actorId: null,
          entityId: { in: ids },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { entityId: true, createdAt: true },
      })
    : [];
  return new Map(rows.map((r) => [r.entityId, r.createdAt]));
}

const nairobiDay = (date: string) => {
  const start = new Date(`${date}T00:00:00+03:00`);
  return { start, end: new Date(+start + 86400000) };
};

// Exceptions received on the business date, scoped to the branch in the database.
async function lateOnDate(tx: Tx, branchId: string, date: string) {
  const { start, end } = nairobiDay(date);
  const ids = await tx.$queryRaw<{ id: string }[]>`
    SELECT e."entityId" AS id
    FROM "AuditEvent" e
    JOIN "PaymentAttempt" a ON a.id = e."entityId"
    JOIN "Payment" p ON p.id = a."paymentId"
    JOIN "Order" o ON o.id = p."orderId"
    WHERE e.action = ${lateSuccessAction} AND e."entityType" = 'PaymentAttempt'
      AND e."actorId" IS NULL AND o."branchId" = ${branchId}::uuid
      AND p.method = 'TEST' AND e."createdAt" >= ${start} AND e."createdAt" < ${end}
    ORDER BY e."createdAt" DESC, e.id DESC
    LIMIT ${lateLimit + 1}`;
  const attemptIds = ids.slice(0, lateLimit).map((r) => r.id);
  const where = { id: { in: attemptIds } };
  const payments = attemptIds.length
    ? await tx.payment.findMany({
        where: { order: { branchId }, attempts: { some: where } },
        select: selection(1, where),
      })
    : [];
  const rank = (p: Reviewed) => attemptIds.indexOf(p.attempts[0]!.id);
  return {
    payments: payments.sort((a, b) => rank(a) - rank(b)),
    more: ids.length > lateLimit,
  };
}

// Each payment contributes at most one capture, regardless of retries or later refunds.
// A test intent is not a capture: use the successful resolution, never initiation.
async function closing(tx: Tx, branchId: string, date: string) {
  const { start, end } = nairobiDay(date);
  return tx.$queryRaw<PaymentReview["rows"]>`
    WITH tenders AS (
      SELECT p.id, p.method, p.currency, p.captured, p."createdAt"
      FROM "Payment" p JOIN "Order" o ON o.id = p."orderId"
      WHERE o."branchId" = ${branchId}::uuid AND p.method IN ('CASH', 'TEST')
    ), facts AS (
      SELECT method, currency, captured, 0::numeric AS refunded, 1 AS payment, 0 AS refund,
        CASE WHEN method = 'CASH' THEN "createdAt" ELSE (
          SELECT MIN(a."resolvedAt") FROM "PaymentAttempt" a
          WHERE a."paymentId" = t.id AND a.provider = 'test' AND a.status = 'SUCCEEDED'
        ) END AS posted
      FROM tenders t WHERE captured > 0
      UNION ALL
      SELECT t.method, r.currency, 0, r.amount, 0, 1, r."decidedAt"
      FROM "Refund" r JOIN tenders t ON t.id = r."paymentId"
      WHERE r.status = 'APPROVED'
    )
    SELECT method, currency, SUM(payment)::int AS payments, SUM(refund)::int AS refunds,
      SUM(captured)::numeric(30,2)::text AS captured, SUM(refunded)::numeric(30,2)::text AS refunded,
      SUM(captured-refunded)::numeric(30,2)::text AS net
    FROM facts WHERE posted >= ${start} AND posted < ${end}
    GROUP BY currency, method ORDER BY currency, method`;
}

@Injectable()
export class PaymentReviewService {
  constructor(@Inject(Db) private readonly db: PrismaClient) {}

  async lookup(actor: Staff, body: unknown): Promise<ReviewedPayment> {
    const branchId = requireStaff(actor, ...permissions);
    const { reference, page } = read(paymentLookup, body);
    const byId = uuid.safeParse(reference);
    const attempt = byId.success ? undefined : { providerReference: reference };
    return commerceTx(
      this.db,
      async (tx) => {
        const payment = await tx.payment.findFirst({
          where: {
            order: { branchId },
            method: { in: methods },
            ...(byId.success
              ? { id: byId.data }
              : { attempts: { some: attempt } }),
          },
          select: selection(pageSize, attempt, (page - 1) * pageSize),
        });
        if (!payment || (page > 1 && !payment.attempts.length)) throw missing();
        return project(
          payment,
          pageSize,
          await dbTime(tx),
          await lateSuccesses(tx, [payment]),
        );
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async report(actor: Staff, query: unknown): Promise<PaymentReview> {
    const branchId = requireStaff(actor, ...permissions);
    const { date, page } = read(paymentClosing, query);
    return commerceTx(
      this.db,
      async (tx) => {
        const rows = await closing(tx, branchId, date);
        const payments = await tx.payment.findMany({
          where: {
            order: { branchId },
            method: "TEST",
            captured: 0,
            attempts: {
              some: { status: { in: ["PENDING", "FAILED", "CANCELLED"] } },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (Number(page ?? 1) - 1) * pageSize,
          take: pageSize + 1,
          select: selection(1),
        });
        const late = await lateOnDate(tx, branchId, date);
        const unsettled = payments.slice(0, pageSize);
        const received = await lateSuccesses(tx, [
          ...unsettled,
          ...late.payments,
        ]);
        const now = await dbTime(tx);
        return {
          date,
          rows,
          unsettled: unsettled.map((p) => project(p, 1, now, received)),
          hasMore: payments.length > pageSize,
          lateSuccesses: late.payments.map((p) => project(p, 1, now, received)),
          moreLateSuccesses: late.more,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}

const nullableTime: SchemaObject = { ...timestampSchema, nullable: true };
const money = (description: string): SchemaObject => ({
  ...moneySchema,
  description,
});
const states = [
  "UNPAID",
  "PENDING",
  "FAILED",
  "PARTIALLY_PAID",
  "SUCCEEDED",
  "CANCELLED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
];
const reviewedPayment = objectOf(
  {
    paymentId: uuidSchema,
    method: { type: "string", enum: methods },
    status: { type: "string", enum: states },
    currency: { type: "string", example: "KES" },
    amount: money("Amount due on the payment."),
    captured: money("Amount captured so far."),
    refunded: money("Amount refunded so far."),
    createdAt: timestampSchema,
    order: objectOf({
      id: uuidSchema,
      orderNumber: { type: "string", example: "HI-0123456789abcdef01234567" },
      status: {
        type: "string",
        enum: [
          "PENDING_PAYMENT",
          "CONFIRMED",
          "PROCESSING",
          "READY_FOR_PICKUP",
          "READY_FOR_DISPATCH",
          "SHIPPED",
          "COMPLETED",
          "CANCELLED",
          "REFUNDED",
        ],
      },
      expiresAt: {
        ...nullableTime,
        description: "Payment deadline of the order; null when it has none.",
      },
      deadlinePassed: {
        type: "boolean",
        description: "True when the payment deadline has passed.",
      },
    }),
    attempts: listOf(
      objectOf({
        id: uuidSchema,
        providerReference: { type: "string", example: "test-0001" },
        status: { type: "string", enum: states },
        createdAt: timestampSchema,
        resolvedAt: nullableTime,
        lateSuccessAt: {
          ...nullableTime,
          description:
            "When a verified, fully matching success arrived after the order expired; it was rejected and settled nothing.",
        },
      }),
    ),
    hasMoreAttempts: {
      type: "boolean",
      description: "True when more attempts exist than are listed.",
    },
  },
  [],
  "A cash or test-provider payment with its order and payment attempts, newest attempt first.",
);
const paymentReview = objectOf({
  date: { type: "string", format: "date", example: "2026-01-15" },
  rows: listOf(
    objectOf({
      method: { type: "string", enum: methods },
      currency: { type: "string", example: "KES" },
      payments: {
        type: "integer",
        minimum: 0,
        description: "Payments captured on the day.",
      },
      refunds: {
        type: "integer",
        minimum: 0,
        description: "Refunds approved on the day.",
      },
      captured: money("Total captured on the day."),
      refunded: money("Total refunded on the day."),
      net: money("Captured minus refunded."),
    }),
  ),
  unsettled: listOf(reviewedPayment),
  hasMore: {
    type: "boolean",
    description: "True when more unsettled payments follow this page.",
  },
  lateSuccesses: listOf(reviewedPayment),
  moreLateSuccesses: {
    type: "boolean",
    description: "True when more late successes exist than are listed.",
  },
});

@ApiTags("Commerce")
@Requires(...permissions)
@Controller("admin/reports/payments")
export class PaymentReviewController {
  constructor(
    @Inject(PaymentReviewService) private readonly review: PaymentReviewService,
  ) {}

  @Endpoint("Review payments for a business day", {
    description:
      "Closing report for one Nairobi business day (Africa/Nairobi) for the caller's branch, covering cash and test-provider payments only. `rows` totals what was captured and refunded that day per payment method and currency: each payment counts once, a cash payment when it was created and a test payment when its provider success was resolved, and a refund counts when it was approved. `unsettled` lists test payments with nothing captured yet and a pending, failed or cancelled attempt, newest first, 20 per page. `lateSuccesses` lists payments that, on that day, received a verified success after the order's payment deadline; those were rejected and settled nothing, and need follow-up (up to 50, with `moreLateSuccesses` set when there are more). Each payment here carries only one attempt; use the lookup for its full history.",
    query: paymentClosing,
    queryNotes: {
      date: "Nairobi business day, `YYYY-MM-DD`.",
      page: "Page of unsettled payments, 20 per page. Defaults to 1.",
    },
    response: paymentReview,
    errors: [
      [
        400,
        "The date is missing or invalid, or the page is not a whole number from 1 to 9999.",
      ],
    ],
  })
  @Get()
  report(@Actor() actor: Staff, @Query() query: unknown) {
    return this.review.report(actor, query);
  }

  // Keep the search term out of access logs and browser history.
  @Endpoint("Look up a payment by id or provider reference", {
    description:
      "Finds one cash or test-provider payment in the caller's branch, by payment id (a UUID) or by the provider reference of one of its attempts, and returns it with its order. A lookup by id lists the payment's attempts, newest first, 20 per page; a lookup by provider reference lists only the attempt with that reference. It is a POST, and changes nothing, so that the reference stays out of access logs and browser history.",
    body: paymentLookup,
    bodyDescription:
      "`reference` is a payment id or an attempt's provider reference. `page` selects the page of attempts, 20 per page, and defaults to 1.",
    response: reviewedPayment,
    ok: "The payment was found.",
    errors: [
      [
        400,
        "The reference is empty, too long or contains unsupported characters, or the page is out of range.",
      ],
      [
        404,
        "No cash or test payment in the caller's branch matches the reference, or the page is beyond its last attempt.",
      ],
    ],
  })
  @Post("lookup")
  @HttpCode(200)
  lookup(@Actor() actor: Staff, @Body() body: unknown) {
    return this.review.lookup(actor, body);
  }
}
