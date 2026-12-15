import { ForbiddenException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Db } from "../db";

const label = z.string().trim().min(1).max(250);
const evidence = z.object({
  name: label.nullable().catch(null),
  priceConfidence: label.nullable().catch(null),
  attributes: z.record(z.string(), z.unknown()).catch({}),
});

function sourceLabel(raw: string) {
  if (raw.length > 2048 || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return url.origin + url.pathname;
}

function observations(raw: Prisma.JsonValue) {
  const parsed = evidence.safeParse(raw);
  if (!parsed.success)
    return { name: null, priceConfidence: null, attributes: {} };
  const { name, priceConfidence, attributes } = parsed.data;
  const entries = Object.entries(attributes).filter(
    ([key, value]) =>
      label.safeParse(key).success &&
      (typeof value === "number" || label.safeParse(value).success),
  );
  return {
    name,
    priceConfidence,
    attributes: Object.fromEntries(entries.slice(0, 50)),
  };
}

export async function researchLeads(
  db: Db,
  canManageServices: boolean,
  {
    q,
    kind,
    page,
    pageSize,
  }: {
    q?: string;
    kind?: "PRODUCT" | "SERVICE";
    page: number;
    pageSize: number;
  },
) {
  if (kind === "SERVICE" && !canManageServices)
    throw new ForbiddenException("Service management permission required");
  const where: Prisma.ResearchLeadWhereInput = {
    kind:
      kind ?? (canManageServices ? { in: ["PRODUCT", "SERVICE"] } : "PRODUCT"),
    ...(q
      ? {
          OR: [
            { sourceKey: { contains: q, mode: "insensitive" } },
            {
              observations: {
                path: ["name"],
                string_contains: q,
                mode: "insensitive",
              },
            },
            { product: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const [rows, total] = await db.$transaction([
    db.researchLead.findMany({
      where,
      select: {
        id: true,
        kind: true,
        sourceUrl: true,
        observations: true,
        product: {
          select: { id: true, name: true, published: true, archived: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.researchLead.count({ where }),
  ]);
  return {
    items: rows.map(({ id, kind, sourceUrl, observations: raw, product }) => ({
      id,
      kind,
      product,
      source: sourceLabel(sourceUrl),
      ...observations(raw),
    })),
    total,
    page,
    pageSize,
  };
}
