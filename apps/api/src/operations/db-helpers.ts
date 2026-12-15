import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { canonicalPhone } from "@hair/shared";
import { pagination, parse, uuid } from "./input";

export type Tx = Prisma.TransactionClient;
export interface Staff {
  id: string;
  branchId: string | null;
  permissions: string[];
}

export function branch(actor: Staff): string {
  if (!actor.branchId)
    throw new ForbiddenException("A staff branch is required");
  return actor.branchId;
}

export function page(query: unknown) {
  const { offset, limit } = parse(pagination, query);
  return { skip: offset, take: limit };
}
export const id = (value: string) => parse(uuid, value);
export const missing = () => new NotFoundException("Record not found");

export const contains = (value: string) => ({
  contains: value,
  mode: "insensitive" as const,
});
// Staff type phone numbers in local, international or partial form; stored numbers are canonical.
function phoneTerms(q: string) {
  const digits = q.replace(/[\s()-]/g, "");
  if (!/^\+?\d{3,}$/.test(digits)) return [];
  const terms = new Set([digits]);
  const canonical = canonicalPhone(q);
  if (canonical) terms.add(canonical);
  if (/^0[17]/.test(digits)) terms.add(`+254${digits.slice(1)}`);
  if (/^254[17]/.test(digits)) terms.add(`+${digits}`);
  return [...terms];
}
export function nameOrPhone(q: string) {
  return [
    { name: contains(q) },
    ...phoneTerms(q).map((term) => ({ phone: { contains: term } })),
  ];
}
export function pageOf<T>(
  rows: T[],
  total: number,
  skip: number,
  take: number,
) {
  return {
    items: rows.slice(0, take),
    total,
    offset: skip,
    limit: take,
    hasMore: rows.length > take,
  };
}
export const contactSelect = {
  id: true,
  name: true,
  phone: true,
  email: true,
} as const;

type ContactInput = { name: string; phone: string; email?: string };
type StaffMatch = {
  actor: Staff;
  source: "CRM" | "CONVERSATION" | "SERVICE_INTAKE";
  verification?: { method: "IN_PERSON"; evidence: string };
};
type ContactProfile = Prisma.CustomerGetPayload<{
  select: typeof contactSelect;
}>;

export function matchContact(
  tx: Tx,
  branchId: string,
  c: ContactInput,
  mode: "GUEST",
): Promise<{ id: string }>;
export function matchContact(
  tx: Tx,
  branchId: string,
  c: ContactInput,
  mode: StaffMatch,
): Promise<ContactProfile>;
export async function matchContact(
  tx: Tx,
  branchId: string,
  c: ContactInput,
  mode: "GUEST" | StaffMatch,
) {
  if (mode !== "GUEST") {
    const needed = {
      CRM: "customers.manage",
      CONVERSATION: "communications.manage",
      SERVICE_INTAKE: "services.manage",
    };
    if (
      !mode ||
      mode.actor.branchId !== branchId ||
      !mode.actor.permissions.includes(needed[mode.source]) ||
      (mode.source === "CONVERSATION" && mode.verification)
    )
      throw new ForbiddenException();
  }
  // Concurrent arrivals from different channels must neither duplicate nor overwrite an existing contact.
  const created =
    await tx.$executeRaw`INSERT INTO "Customer" (id, name, phone, email) VALUES
    (${randomUUID()}::uuid, ${c.name}, ${c.phone}, ${c.email ?? null}) ON CONFLICT (phone) DO NOTHING`;
  const identity = await tx.customer.findUniqueOrThrow({
    where: { phone: c.phone },
    select: { id: true },
  });
  if (mode === "GUEST") return identity;
  const key = { customerId: identity.id, branchId };
  if (
    !(await tx.customerBranch.findUnique({
      where: { customerId_branchId: key },
    }))
  ) {
    if (!created && !mode.verification)
      throw new ConflictException("Branch contact verification required");
    const linked = await tx.customerBranch.createMany({
      data: [key],
      skipDuplicates: true,
    });
    if (linked.count)
      await tx.auditEvent.create({
        data: {
          actorId: mode.actor.id,
          action: "customer.branch-linked",
          entityType: "Customer",
          entityId: identity.id,
          details: {
            branchId,
            source: mode.source,
            method: mode.verification?.method ?? "NEW_STAFF_CONTACT",
            ...(mode.verification
              ? { evidence: mode.verification.evidence }
              : {}),
          },
        },
      });
  }
  return tx.customer.findUniqueOrThrow({
    where: { id: identity.id },
    select: contactSelect,
  });
}

export async function scopedCustomer(tx: Tx, actor: Staff, customerId: string) {
  const attached = await tx.customerBranch.findUnique({
    where: {
      customerId_branchId: {
        customerId: id(customerId),
        branchId: branch(actor),
      },
    },
  });
  if (!attached) throw missing();
}

export function eligibleStaff(
  branchId: string,
  permission?: string,
): Prisma.UserWhereInput {
  return {
    branchId,
    active: true,
    ...(permission
      ? {
          roles: {
            some: {
              role: {
                permissions: { some: { permission: { code: permission } } },
              },
            },
          },
        }
      : {}),
  };
}

export async function activeStaff(
  tx: Tx,
  userId: string,
  branchId: string,
  permission?: string,
) {
  const user = await tx.user.findFirst({
    where: { id: userId, ...eligibleStaff(branchId, permission) },
    select: { id: true },
  });
  if (!user) throw missing();
}
