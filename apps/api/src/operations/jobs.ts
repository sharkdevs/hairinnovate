import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Prisma, type ServiceJob, type ServiceJobStatus } from "@prisma/client";
import type { ServiceCollectionReceipt } from "@hair/contracts/service-collection";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { Db } from "../db";
import { postMovement } from "../inventory/ledger";
import {
  activeStaff,
  branch,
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
import * as input from "./input";
import { canChangeStatus } from "./rules";
import { publishNoticeEvent } from "./notifications";
import { beginCommand } from "./idempotency";
import { openJobs, serviceWorkload, workloadFilter } from "./workload";

const publicType = {
  id: true,
  name: true,
  kind: true,
  indicativePrice: true,
  currency: true,
} as const;
const card = {
  id: true,
  jobNumber: true,
  branchId: true,
  customerId: true,
  serviceTypeId: true,
  itemDescription: true,
  instructions: true,
  status: true,
  priority: true,
  dueAt: true,
  assignedTo: true,
  approvedTotal: true,
  quotedTotal: true,
  amountPaid: true,
  currency: true,
  createdAt: true,
  customer: { select: { name: true } },
  assignee: { select: { id: true, name: true } },
  serviceType: { select: { name: true, kind: true } },
} as const;
const quoteView = {
  id: true,
  revision: true,
  scope: true,
  specification: true,
  dueAt: true,
  total: true,
  currency: true,
  deposit: true,
  lines: {
    select: {
      description: true,
      quantity: true,
      unitPrice: true,
      currency: true,
    },
  },
  approval: { select: { decision: true, createdAt: true } },
} as const;
const technicianCard = {
  id: true,
  jobNumber: true,
  status: true,
  priority: true,
  dueAt: true,
  itemDescription: true,
  conditionOnIntake: true,
  instructions: true,
  serviceType: { select: { name: true, kind: true } },
  items: {
    take: 30,
    select: { description: true, condition: true, accessories: true },
  },
  // The workshop sees only the revision the customer has approved and that is still current.
  // Issuing a revision clears the job's approved total until it is approved, so a superseded or
  // declined revision, and the earlier specification it replaces, disappear from this view.
  quotes: {
    take: 1,
    orderBy: { revision: "desc" },
    where: {
      approval: { decision: "APPROVED" },
      job: { approvedTotal: { not: null } },
    },
    select: {
      revision: true,
      scope: true,
      specification: true,
      approval: { select: { decision: true } },
    },
  },
  materials: {
    take: 50,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      variantId: true,
      locationId: true,
      quantity: true,
      reference: true,
      variant: { select: { sku: true } },
    },
  },
  qualityChecks: {
    take: 50,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { passed: true, notes: true, createdAt: true },
  },
} satisfies Prisma.ServiceJobSelect;
const requestRelations = {
  serviceType: { select: { name: true, active: true } },
  job: { select: { id: true, jobNumber: true } },
} as const;
const custodyView = {
  id: true,
  from: true,
  to: true,
  reason: true,
  actorId: true,
  createdAt: true,
} as const;
const staffDetail = {
  ...card,
  customer: { select: { name: true, phone: true } },
  conditionOnIntake: true,
  collectorName: true,
  specification: true,
  items: true,
  history: { orderBy: { createdAt: "desc" }, take: 100 },
  quotes: { orderBy: { revision: "desc" }, take: 50, select: quoteView },
  assignments: { orderBy: { createdAt: "desc" }, take: 100 },
  materials: {
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { variant: { select: { sku: true } } },
  },
  qualityChecks: { orderBy: { createdAt: "desc" }, take: 100 },
  appointments: { orderBy: { startsAt: "desc" }, take: 100 },
  custody: { orderBy: { sequence: "desc" }, take: 100, select: custodyView },
  settlements: { orderBy: { createdAt: "desc" }, take: 100 },
  handover: true,
} as const;
const hash = (token: string) => createHash("sha256").update(token).digest();
const ref = (prefix: string) =>
  `${prefix}-${randomBytes(8).toString("hex").toUpperCase()}`;
const conflict = (message: string) => new ConflictException(message);
const closed = (job: ServiceJob) =>
  ["COMPLETED", "CANCELLED"].includes(job.status);
const jsonObject = (value: Prisma.JsonValue | null) =>
  value === null ? undefined : (value as Prisma.InputJsonValue);

async function lockJob(tx: Tx, jobId: string) {
  await tx.$queryRaw`SELECT id FROM "ServiceJob" WHERE id = ${id(jobId)}::uuid FOR UPDATE`;
  const job = await tx.serviceJob.findUnique({ where: { id: jobId } });
  if (!job) throw missing();
  return job;
}

// A receipt shows the readable job number. The canonical id is still accepted for earlier receipts and staff links.
function jobKey(reference: string): { id: string } | { jobNumber: string } {
  const value = reference.trim();
  return /^JOB-[0-9a-f]{16}$/i.test(value)
    ? { jobNumber: value.toUpperCase() }
    : { id: id(value) };
}

function verifyToken(job: Pick<ServiceJob, "tokenHash">, token?: string) {
  if (
    !token ||
    !/^[\w-]{43}$/.test(token) ||
    !timingSafeEqual(hash(token), Buffer.from(job.tokenHash, "hex"))
  )
    throw missing();
}

async function history(
  tx: Tx,
  job: ServiceJob,
  status: ServiceJobStatus,
  actorId: string | null,
  reason: string,
  patch: Prisma.ServiceJobUncheckedUpdateInput = {},
  work = false,
) {
  await tx.jobStatusHistory.create({
    data: {
      jobId: job.id,
      fromStatus: job.status,
      toStatus: status,
      reason,
      actorId,
    },
  });
  await publishNoticeEvent(
    tx,
    status === "COMPLETED" ? "ServiceJobCompleted" : "ServiceJobStatusChanged",
    job.id,
    { from: job.status, to: status },
  );
  return tx.serviceJob.update({
    where: { id: job.id },
    data: { ...patch, status },
    select: work ? technicianCard : card,
  });
}

type JobCard = Prisma.ServiceJobGetPayload<{ select: typeof card }>;
type IssuedJob = JobCard & { accessToken: string };
type RepeatedJob = JobCard & { repeated: true };

@Injectable()
export class JobService {
  constructor(@Inject(Db) private readonly db: Db) {}

  async types() {
    const [items, branches] = await this.db.$transaction([
      this.db.serviceType.findMany({
        where: { active: true },
        select: publicType,
        orderBy: { name: "asc" },
        take: 200,
      }),
      this.db.branch.findMany({
        where: { active: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 200,
      }),
    ]);
    return { items, branches };
  }

  async allTypes(query: unknown) {
    const {
      offset,
      limit,
      q,
      id: typeId,
    } = input.parse(input.savedSearch, query);
    const where = {
      ...(q ? { name: contains(q) } : {}),
      ...(typeId ? { id: typeId } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.serviceType.findMany({
        where,
        select: { ...publicType, active: true },
        orderBy: [{ active: "desc" }, { name: "asc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      }),
      this.db.serviceType.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  newType(actor: Staff, raw: unknown) {
    const d = input.parse(input.newType, raw);
    if (
      d.indicativePrice !== undefined &&
      !actor.permissions.includes("prices.edit")
    )
      throw new ForbiddenException();
    return this.db.$transaction(async (tx) => {
      const type = await tx.serviceType.create({ data: d, select: publicType });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "service.type.created",
          entityType: "ServiceType",
          entityId: type.id,
        },
      });
      return type;
    });
  }

  editType(actor: Staff, typeId: string, raw: unknown) {
    const d = input.parse(input.editType, raw);
    if (
      d.indicativePrice !== undefined &&
      !actor.permissions.includes("prices.edit")
    )
      throw new ForbiddenException();
    return this.db.$transaction(async (tx) => {
      const type = await tx.serviceType.update({
        where: { id: id(typeId) },
        data: d,
        select: { ...publicType, active: true },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "service.type.updated",
          entityType: "ServiceType",
          entityId: type.id,
          details: { fields: Object.keys(d) },
        },
      });
      return type;
    });
  }

  request(raw: unknown, key?: string) {
    const d = input.parse(input.serviceRequest, raw);
    return this.db.$transaction(async (tx) => {
      const command = await beginCommand(
        tx,
        "operations.service-request",
        key,
        d,
      );
      const select = { id: true, reference: true, status: true } as const;
      if (command?.previousId)
        return tx.serviceRequest.findUniqueOrThrow({
          where: { id: command.previousId },
          select,
        });
      const type = await tx.serviceType.findFirst({
        where: { id: d.serviceTypeId, active: true },
      });
      if (
        !type ||
        !(await tx.branch.findFirst({
          where: { id: d.branchId, active: true },
          select: { id: true },
        }))
      )
        throw missing();
      if (
        ["CUSTOM", "CUSTOM_WIG"].includes(type.kind) &&
        !Object.keys(d.specification ?? {}).length
      )
        throw new BadRequestException("Custom requests need a specification");
      const request = await tx.serviceRequest.create({
        data: { ...d, reference: ref("REQ") },
        select,
      });
      await command?.finish?.(request.id);
      return request;
    });
  }

  async requests(actor: Staff, query: unknown) {
    const { offset, limit, q, status } = input.parse(input.requestQueue, query);
    const where = {
      branchId: branch(actor),
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ reference: contains(q) }, ...nameOrPhone(q)] } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.serviceRequest.findMany({
        where,
        include: requestRelations,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
      }),
      this.db.serviceRequest.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  async requestDetail(actor: Staff, requestId: string) {
    const result = await this.db.serviceRequest.findFirst({
      where: { id: id(requestId), branchId: branch(actor) },
      include: requestRelations,
    });
    if (!result) throw missing();
    return result;
  }

  async assignees(actor: Staff, query: unknown) {
    return {
      items: await this.db.user.findMany({
        where: eligibleStaff(branch(actor), "services.work"),
        select: { id: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        ...page(query),
      }),
    };
  }

  intake(actor: Staff, raw: unknown): Promise<IssuedJob>;
  intake(
    actor: Staff,
    raw: unknown,
    key: string | undefined,
  ): Promise<IssuedJob | RepeatedJob>;
  intake(
    actor: Staff,
    raw: unknown,
    key?: string,
  ): Promise<IssuedJob | RepeatedJob> {
    const d = input.parse(input.intake, raw);
    const branchId = branch(actor);
    return this.db.$transaction(async (tx) => {
      // A repeat of the same form is scoped to this branch and staff member. It returns the job that was
      // created, never its private code, which is only ever shown in the first response.
      const command = await beginCommand(
        tx,
        `operations.intake:${branchId}:${actor.id}`,
        key,
        d,
      );
      if (command?.previousId) {
        const job = await tx.serviceJob.findFirstOrThrow({
          where: { id: command.previousId, branchId },
          select: card,
        });
        return { ...job, repeated: true as const };
      }
      let customerId = d.customerId,
        serviceTypeId = d.serviceTypeId;
      let specification: Prisma.InputJsonValue | undefined = d.specification;
      if (d.requestId) {
        const claimed = await tx.serviceRequest.updateMany({
          where: { id: d.requestId, branchId, status: "REQUESTED" },
          data: { status: "RECEIVED" },
        });
        if (!claimed.count) throw conflict("Request unavailable for intake");
        const req = await tx.serviceRequest.findUniqueOrThrow({
          where: { id: d.requestId },
        });
        if (d.verifiedPhone !== req.phone)
          throw new ConflictException(
            "Verified contact does not match this request",
          );
        customerId = (
          await matchContact(tx, branchId, req, {
            actor,
            source: "SERVICE_INTAKE",
            verification: {
              method: "IN_PERSON",
              evidence: `Intake for ${req.reference}`,
            },
          })
        ).id;
        serviceTypeId = req.serviceTypeId;
        specification ??= jsonObject(req.specification);
      } else {
        await scopedCustomer(tx, actor, customerId!);
      }
      const type = await tx.serviceType.findFirst({
        where: { id: serviceTypeId!, active: true },
      });
      if (!type) throw missing();
      if (
        ["CUSTOM", "CUSTOM_WIG"].includes(type.kind) &&
        !Object.keys(specification ?? {}).length
      )
        throw new BadRequestException("Custom jobs need a specification");
      const accessToken = randomBytes(32).toString("base64url");
      const job = await tx.serviceJob.create({
        data: {
          jobNumber: ref("JOB"),
          tokenHash: hash(accessToken).toString("hex"),
          branchId,
          customerId: customerId!,
          serviceTypeId: type.id,
          requestId: d.requestId,
          itemDescription: d.itemDescription,
          conditionOnIntake: d.conditionOnIntake,
          instructions: d.instructions,
          collectorName: d.collectorName,
          priority: d.priority,
          dueAt: d.dueAt,
          specification,
          items: {
            create: {
              description: d.itemDescription,
              condition: d.conditionOnIntake,
              accessories: d.accessories,
            },
          },
          history: {
            create: {
              toStatus: "RECEIVED",
              actorId: actor.id,
              reason: "Item accepted at intake",
            },
          },
          custody: {
            create: {
              from: "CUSTOMER",
              to: actor.id,
              reason: "Intake receipt issued",
              actorId: actor.id,
            },
          },
        },
        select: card,
      });
      await publishNoticeEvent(tx, "ServiceJobCreated", job.id, { branchId });
      await command?.finish?.(job.id);
      return { ...job, accessToken };
    });
  }

  async list(actor: Staff, query: unknown, work = false) {
    const { offset, limit, q, status, due, assigned } = input.parse(
      input.jobQueue,
      query,
    );
    const where: Prisma.ServiceJobWhereInput = {
      branchId: branch(actor),
      ...(work ? { assignedTo: actor.id } : {}),
      ...(due || assigned
        ? { AND: [openJobs, workloadFilter({ due, assigned })] }
        : {}),
      ...(status === "OPEN"
        ? { status: { notIn: ["COMPLETED", "CANCELLED"] } }
        : status
          ? { status }
          : {}),
      ...(q
        ? {
            OR: [
              { jobNumber: contains(q) },
              { itemDescription: contains(q) },
              // Technicians are never shown customer identity, so it must not be searchable either.
              ...(work ? [] : [{ customer: { OR: nameOrPhone(q) } }]),
            ],
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.serviceJob.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit + 1,
        select: work ? technicianCard : card,
      }),
      this.db.serviceJob.count({ where }),
    ]);
    return pageOf(rows, total, offset, limit);
  }

  async workload(actor: Staff, work = false) {
    return serviceWorkload(this.db, actor, work);
  }

  async detail(actor: Staff, jobId: string, work = false) {
    const where = {
      id: id(jobId),
      branchId: branch(actor),
      ...(work ? { assignedTo: actor.id } : {}),
    };
    const result = await this.db.serviceJob.findFirst({
      where,
      select: work ? technicianCard : staffDetail,
    });
    if (!result) throw missing();
    return result;
  }

  // A reprint of the recorded collection: the approved revision, the immutable test settlements and
  // the handover. Only a completed job with a verified handover and a fully settled approved total has
  // one (a zero total needs no settlement); nothing here is a new sale, payment or approval, and no
  // access code or verification detail is projected. Every field comes from a record that no longer
  // changes once the job is completed, so each reprint is identical.
  async collectionReceipt(
    actor: Staff,
    jobId: string,
  ): Promise<ServiceCollectionReceipt> {
    const where = { id: id(jobId), branchId: branch(actor) };
    return this.db.$transaction(
      async (tx) => {
        const job = await tx.serviceJob.findFirst({
          where,
          select: {
            id: true,
            jobNumber: true,
            status: true,
            itemDescription: true,
            currency: true,
            approvedTotal: true,
            amountPaid: true,
            quotes: {
              orderBy: { revision: "desc" },
              take: 1,
              select: {
                revision: true,
                scope: true,
                specification: true,
                total: true,
                currency: true,
                // Lines keep no entry order, so a fixed order keeps reprints identical.
                lines: {
                  orderBy: [
                    { description: "asc" },
                    { quantity: "asc" },
                    { unitPrice: "asc" },
                    { id: "asc" },
                  ],
                  select: {
                    description: true,
                    quantity: true,
                    unitPrice: true,
                  },
                },
                approval: { select: { decision: true, createdAt: true } },
              },
            },
            handover: { select: { collectorName: true, createdAt: true } },
          },
        });
        if (!job) throw missing();
        const [quote] = job.quotes;
        // Totals come from every settlement row; only the listing below is capped.
        const settled = await tx.jobSettlement.aggregate({
          where: { jobId: job.id },
          _sum: { amount: true },
          _count: true,
        });
        const paid = settled._sum.amount ?? new Prisma.Decimal(0);
        if (
          job.status !== "COMPLETED" ||
          !job.handover ||
          !job.approvedTotal ||
          quote?.approval?.decision !== "APPROVED" ||
          quote.currency !== job.currency ||
          !quote.total.eq(job.approvedTotal) ||
          !job.amountPaid.eq(job.approvedTotal) ||
          !paid.eq(job.approvedTotal)
        )
          throw conflict(
            "Collection receipt needs full settlement and a completed handover",
          );
        const payments = await tx.jobSettlement.findMany({
          where: { jobId: job.id },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 100,
          select: { amount: true, createdAt: true },
        });
        return {
          jobNumber: job.jobNumber,
          itemDescription: job.itemDescription,
          currency: job.currency,
          quote: {
            revision: quote.revision,
            scope: quote.scope,
            specification: quote.specification as Record<string, string> | null,
            approvedAt: quote.approval.createdAt.toISOString(),
            lines: quote.lines.map((line) => ({
              description: line.description,
              quantity: line.quantity,
              unitPrice: line.unitPrice.toFixed(2),
              lineTotal: line.unitPrice.times(line.quantity).toFixed(2),
            })),
            total: quote.total.toFixed(2),
          },
          payments: payments.map((p) => ({
            amount: p.amount.toFixed(2),
            paidAt: p.createdAt.toISOString(),
          })),
          paymentCount: settled._count,
          paid: paid.toFixed(2),
          balance: quote.total.minus(paid).toFixed(2),
          collectedBy: job.handover.collectorName,
          collectedAt: job.handover.createdAt.toISOString(),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async privateJob(reference: string, token?: string) {
    if (!token || !/^[\w-]{43}$/.test(token)) throw missing();
    const result = await this.db.serviceJob.findFirst({
      where: { ...jobKey(reference), tokenHash: hash(token).toString("hex") },
      select: {
        id: true,
        jobNumber: true,
        status: true,
        itemDescription: true,
        dueAt: true,
        currency: true,
        amountPaid: true,
        quotedTotal: true,
        approvedTotal: true,
        quotes: { select: quoteView, orderBy: { revision: "desc" }, take: 50 },
      },
    });
    if (!result) throw missing();
    return result;
  }

  private mutate<T>(
    actor: Staff,
    jobId: string,
    work: boolean,
    fn: (tx: Tx, job: ServiceJob) => Promise<T>,
  ) {
    return this.db.$transaction(async (tx) => {
      const job = await lockJob(tx, jobId);
      if (
        job.branchId !== branch(actor) ||
        (work && job.assignedTo !== actor.id)
      )
        throw missing();
      return fn(tx, job);
    });
  }

  change(actor: Staff, jobId: string, raw: unknown, work = false) {
    const d = input.parse(input.statusChange, raw);
    return this.mutate(actor, jobId, work, async (tx, job) => {
      if (work && !["IN_PROGRESS", "QUALITY_CHECK"].includes(d.status))
        throw new ForbiddenException();
      if (!canChangeStatus(job.status, d.status, job.heldFrom))
        throw conflict("Invalid status transition");
      if (["ON_HOLD", "CANCELLED"].includes(d.status) && !d.reason)
        throw new BadRequestException("Reason required");
      if (
        d.status === "CANCELLED" &&
        (job.amountPaid.gt(0) ||
          (await tx.materialConsumption.count({ where: { jobId } })))
      )
        throw conflict("Resolve payments or materials before cancellation");
      if (d.status === "IN_PROGRESS") {
        const latest = await tx.jobQuote.findFirst({
          where: { jobId },
          orderBy: { revision: "desc" },
          include: { approval: true },
        });
        if (
          !job.assignedTo ||
          latest?.approval?.decision !== "APPROVED" ||
          job.amountPaid.lt(latest.deposit)
        )
          throw conflict(
            "Work requires assignment, current approval and any agreed deposit",
          );
      }
      return history(
        tx,
        job,
        d.status,
        actor.id,
        d.reason ?? "Staff updated work stage",
        {
          heldFrom: d.status === "ON_HOLD" ? job.status : null,
        },
        work,
      );
    });
  }

  quote(actor: Staff, jobId: string, raw: unknown, key?: string) {
    const d = input.parse(input.quote, raw);
    return this.mutate(actor, jobId, false, async (tx, job) => {
      const command = await beginCommand(
        tx,
        `operations.quote:${job.id}:${actor.id}`,
        key,
        d,
      );
      if (command?.previousId)
        return tx.jobQuote.findUniqueOrThrow({
          where: { id: command.previousId },
          select: quoteView,
        });
      if (closed(job) || ["RECEIVED", "ON_HOLD"].includes(job.status))
        throw conflict("Assessment required before quoting");
      const previous = await tx.jobQuote.findFirst({
        where: { jobId },
        orderBy: { revision: "desc" },
      });
      if (
        d.basedOnRevision !== undefined &&
        d.basedOnRevision !== (previous?.revision ?? 0)
      )
        throw conflict("A newer quote revision exists");
      const total = d.lines.reduce(
        (a, l) => a.plus(new Prisma.Decimal(l.unitPrice).times(l.quantity)),
        new Prisma.Decimal(0),
      );
      if (
        total.gte("1000000000000") ||
        total.lt(job.amountPaid) ||
        total.lt(d.deposit) ||
        d.currency !== job.currency
      )
        throw new BadRequestException("Invalid quote total or deposit");
      // A new revision starts from the last one, so an amendment keeps every preference it does not name.
      const inherited = previous?.specification ?? job.specification;
      const specification = d.specification ?? jsonObject(inherited);
      const type = await tx.serviceType.findUnique({
        where: { id: job.serviceTypeId },
        select: { kind: true },
      });
      if (
        ["CUSTOM", "CUSTOM_WIG"].includes(type?.kind ?? "") &&
        !Object.keys(specification ?? {}).length
      )
        throw new BadRequestException("Custom jobs need a specification");
      const result = await tx.jobQuote.create({
        data: {
          jobId,
          scope: d.scope,
          revision: (previous?.revision ?? 0) + 1,
          total,
          currency: d.currency,
          specification,
          dueAt: d.dueAt ?? previous?.dueAt ?? job.dueAt,
          deposit: d.deposit,
          actorId: actor.id,
          lines: {
            create: d.lines.map((line) => ({ ...line, currency: d.currency })),
          },
        },
        select: quoteView,
      });
      await history(
        tx,
        job,
        "AWAITING_CUSTOMER_APPROVAL",
        actor.id,
        `Quote revision ${result.revision} issued`,
        { quotedTotal: total, approvedTotal: null },
      );
      // The earlier values stay on their own revision and are also kept here, so the intake-time
      // specification survives the working copy being replaced when a revision is approved.
      const before = (inherited ?? {}) as Record<string, string>,
        after = (specification ?? {}) as Record<string, string>;
      const changed = Object.fromEntries(
        [...new Set([...Object.keys(before), ...Object.keys(after)])]
          .filter((field) => before[field] !== after[field])
          .map((field) => [
            field,
            { from: before[field] ?? null, to: after[field] ?? null },
          ]),
      );
      if (Object.keys(changed).length)
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: "service.quote.specification_changed",
            entityType: "JobQuote",
            entityId: result.id,
            details: { jobId, revision: result.revision, changed },
          },
        });
      await command?.finish?.(result.id);
      return result;
    });
  }

  approve(reference: string, token: string | undefined, raw: unknown) {
    const d = input.parse(input.decision, raw);
    if (!token || !/^[\w-]{43}$/.test(token)) throw missing();
    const key = jobKey(reference);
    return this.db.$transaction(async (tx) => {
      // Resolve the readable number to the canonical id first; the lock and every later check use that id.
      const jobId =
        "id" in key
          ? key.id
          : (
              await tx.serviceJob.findUnique({
                where: { jobNumber: key.jobNumber },
                select: { id: true },
              })
            )?.id;
      if (!jobId) throw missing();
      const job = await lockJob(tx, jobId);
      verifyToken(job, token);
      const latest = await tx.jobQuote.findFirst({
        where: { jobId },
        orderBy: { revision: "desc" },
        include: { approval: true },
      });
      if (!latest || latest.id !== d.quoteId)
        throw conflict("Quote is not current");
      if (latest.approval?.decision === d.decision)
        return { quoteId: latest.id, decision: d.decision };
      if (latest.approval || job.status !== "AWAITING_CUSTOMER_APPROVAL")
        throw conflict("Quote is no longer awaiting a decision");
      await tx.customerApproval.create({
        data: { quoteId: latest.id, decision: d.decision },
      });
      await tx.auditEvent.create({
        data: {
          action: `service.quote.${d.decision.toLowerCase()}`,
          entityType: "JobQuote",
          entityId: latest.id,
          details: {
            jobId,
            revision: latest.revision,
            method: "PRIVATE_RECEIPT",
          },
        },
      });
      const accepted = d.decision === "APPROVED";
      await history(
        tx,
        job,
        accepted ? "APPROVED" : "ASSESSMENT",
        null,
        `Customer ${d.decision.toLowerCase()} revision ${latest.revision}`,
        accepted
          ? {
              approvedTotal: latest.total,
              dueAt: latest.dueAt,
              specification: jsonObject(latest.specification),
            }
          : {},
      );
      return { quoteId: latest.id, decision: d.decision };
    });
  }

  assign(actor: Staff, jobId: string, raw: unknown) {
    const d = input.parse(input.assignment, raw);
    return this.mutate(actor, jobId, false, async (tx, job) => {
      if (closed(job)) throw conflict("Job is closed");
      await activeStaff(tx, d.userId, job.branchId, "services.work");
      if (job.assignedTo !== d.userId) {
        await tx.jobAssignment.create({
          data: { jobId, userId: d.userId, actorId: actor.id },
        });
        await tx.serviceJob.update({
          where: { id: jobId },
          data: { assignedTo: d.userId },
        });
        await tx.outboxEvent.create({
          data: {
            type: "ServiceJobAssigned",
            aggregateId: jobId,
            payload: { userId: d.userId },
          },
        });
      }
      return { jobId, userId: d.userId };
    });
  }

  material(actor: Staff, jobId: string, raw: unknown, work = false) {
    const d = input.parse(input.material, raw);
    return this.mutate(actor, jobId, work, async (tx, job) => {
      const prior = await tx.materialConsumption.findUnique({
        where: { jobId_reference: { jobId, reference: d.reference } },
      });
      if (prior) {
        if (
          prior.variantId !== d.variantId ||
          prior.locationId !== d.locationId ||
          prior.quantity !== d.quantity
        )
          throw conflict("Material reference already used");
        return work
          ? tx.serviceJob.findUniqueOrThrow({
              where: { id: job.id },
              select: technicianCard,
            })
          : prior;
      }
      if (job.status !== "IN_PROGRESS")
        throw conflict("Materials can only be used during approved work");
      if (
        !(await tx.location.findFirst({
          where: { id: d.locationId, branchId: job.branchId, active: true },
          select: { id: true },
        }))
      )
        throw missing();
      const consumptionId = randomUUID();
      await postMovement(tx, {
        variantId: d.variantId,
        locationId: d.locationId,
        quantityDelta: -d.quantity,
        type: "MATERIAL",
        referenceId: consumptionId,
        reason: "Material issued to service job",
        actorId: actor.id,
      });
      const saved = await tx.materialConsumption.create({
        data: { id: consumptionId, ...d, jobId, actorId: actor.id },
      });
      return work
        ? tx.serviceJob.findUniqueOrThrow({
            where: { id: job.id },
            select: technicianCard,
          })
        : saved;
    });
  }

  async materialOptions(actor: Staff, jobId: string, query: unknown) {
    const branchId = branch(actor),
      { skip, take } = page(query);
    return this.db.$transaction(async (tx) => {
      if (
        !(await tx.serviceJob.findFirst({
          where: { id: id(jobId), branchId, assignedTo: actor.id },
          select: { id: true },
        }))
      )
        throw missing();
      const items = await tx.$queryRaw<
        { variantId: string; sku: string; locationId: string; name: string }[]
      >`
        SELECT v.id AS "variantId",v.sku,l.id AS "locationId",l.name FROM "InventoryBalance" b
        JOIN "ProductVariant" v ON v.id=b."variantId" JOIN "Product" p ON p.id=v."productId"
        JOIN "Location" l ON l.id=b."locationId"
        WHERE l."branchId"=${branchId}::uuid AND l.active AND v.active AND NOT p.archived AND b."onHand">b.reserved+b.unavailable
        ORDER BY v.sku,l.id OFFSET ${skip} LIMIT ${take}`;
      return { items };
    });
  }

  quality(actor: Staff, jobId: string, raw: unknown, work = false) {
    const d = input.parse(input.qc, raw);
    return this.mutate(actor, jobId, work, async (tx, job) => {
      if (job.status !== "QUALITY_CHECK")
        throw conflict("Job is not awaiting quality check");
      await tx.jobQualityCheck.create({
        data: { ...d, jobId, actorId: actor.id },
      });
      return history(
        tx,
        job,
        d.passed ? "READY_FOR_COLLECTION" : "IN_PROGRESS",
        actor.id,
        d.passed ? "Quality check passed" : "Rework required",
        {},
        work,
      );
    });
  }

  settlement(actor: Staff, jobId: string, raw: unknown) {
    const d = input.parse(input.settlement, raw);
    if (
      process.env.NODE_ENV === "production" ||
      !["local", "test", "ci"].includes(
        process.env.APP_ENV ?? process.env.NODE_ENV ?? "",
      )
    )
      throw new ForbiddenException(
        "Simulated settlement requires an explicitly local or test environment",
      );
    return this.mutate(actor, jobId, false, async (tx, job) => {
      const prior = await tx.jobSettlement.findUnique({
        where: { jobId_reference: { jobId, reference: d.reference } },
      });
      if (prior) {
        if (!prior.amount.eq(d.amount) || prior.currency !== d.currency)
          throw conflict("Settlement reference already used");
        return prior;
      }
      const amount = new Prisma.Decimal(d.amount);
      if (
        closed(job) ||
        !job.approvedTotal ||
        ![
          "APPROVED",
          "IN_PROGRESS",
          "QUALITY_CHECK",
          "READY_FOR_COLLECTION",
        ].includes(job.status) ||
        job.currency !== d.currency ||
        !amount.gt(0) ||
        job.amountPaid.plus(amount).gt(job.approvedTotal)
      )
        throw conflict(
          "Settlement exceeds approved balance or job is unavailable",
        );
      await tx.serviceJob.update({
        where: { id: jobId },
        data: { amountPaid: { increment: amount } },
      });
      return tx.jobSettlement.create({
        data: { ...d, jobId, actorId: actor.id },
      });
    });
  }

  addAppointment(actor: Staff, jobId: string, raw: unknown) {
    const d = input.parse(input.appointment, raw);
    return this.mutate(actor, jobId, false, async (tx, job) => {
      if (closed(job)) throw conflict("Job is closed");
      return tx.appointment.create({ data: { ...d, jobId } });
    });
  }

  transfer(actor: Staff, jobId: string, raw: unknown) {
    const d = input.parse(input.custody, raw);
    return this.mutate(actor, jobId, false, async (tx, job) => {
      if (closed(job)) throw conflict("Job is closed");
      const last = await tx.jobCustodyEvent.findFirst({
        where: { jobId },
        orderBy: { sequence: "desc" },
      });
      if (!last || last.to !== d.from || d.from === d.to)
        throw conflict("Custody holder changed or is unchanged");
      // Internal transfers are between branch staff; the handover endpoint is the only customer release.
      await activeStaff(tx, id(d.to), job.branchId);
      return tx.jobCustodyEvent.create({
        data: { ...d, jobId, actorId: actor.id },
        select: custodyView,
      });
    });
  }

  handover(actor: Staff, jobId: string, raw: unknown) {
    const { receiptToken, ...d } = input.parse(input.handover, raw);
    return this.mutate(actor, jobId, false, async (tx, job) => {
      verifyToken(job, receiptToken);
      const cancelledReturn =
        job.status === "CANCELLED" && job.amountPaid.isZero();
      if (
        !cancelledReturn &&
        (job.status !== "READY_FOR_COLLECTION" ||
          !job.approvedTotal ||
          !job.approvedTotal.eq(job.amountPaid))
      )
        throw conflict("Quality check and full settlement required");
      if (
        job.collectorName.trim().toLowerCase() !== d.collectorName.toLowerCase()
      )
        throw conflict("Collector is not authorized");
      if (await tx.jobHandover.findUnique({ where: { jobId } }))
        throw conflict("Item already released");
      const last = await tx.jobCustodyEvent.findFirstOrThrow({
        where: { jobId },
        orderBy: { sequence: "desc" },
      });
      await tx.jobHandover.create({ data: { ...d, actorId: actor.id, jobId } });
      await tx.jobCustodyEvent.create({
        data: {
          jobId,
          from: last.to,
          to: "CUSTOMER",
          reason: "Verified in-person handover",
          actorId: actor.id,
        },
      });
      return history(
        tx,
        job,
        cancelledReturn ? "CANCELLED" : "COMPLETED",
        actor.id,
        "Item released to verified collector",
      );
    });
  }
}
