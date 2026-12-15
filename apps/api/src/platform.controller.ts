import { Controller, Get, Inject, Query } from "@nestjs/common";
import { branchAdminQuery } from "@hair/validation";
import { z } from "zod";
import { Db } from "./db";
import { Actor, Public, Requires } from "./auth/access";
import type { StaffPrincipal } from "@hair/contracts";
@Controller()
export class PlatformController {
  constructor(@Inject(Db) private db: Db) {}
  @Public() @Get("health") async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { status: "ok" };
  }
  @Requires() @Get("admin/dashboard") async dashboard(
    @Actor() user: StaffPrincipal,
  ) {
    const branchId = user.branchId,
      can = (p: string) => user.permissions.includes(p);
    const [products, orders, openJobs, locations] = await Promise.all([
      can("catalogue.read")
        ? this.db.product.count({ where: { archived: false } })
        : null,
      can("orders.read") ? this.db.order.count({ where: { branchId } }) : null,
      can("services.manage") || can("services.work")
        ? this.db.serviceJob.count({
            where: {
              branchId,
              status: { notIn: ["COMPLETED", "CANCELLED"] },
              ...(!can("services.manage") ? { assignedTo: user.id } : {}),
            },
          })
        : null,
      can("inventory.read")
        ? this.db.location.count({ where: { branchId, active: true } })
        : null,
    ]);
    return { products, orders, openJobs, locations };
  }
  @Requires() @Get("admin/locations") async locations(
    @Actor() actor: StaffPrincipal,
  ) {
    return {
      items: await this.db.location.findMany({
        where: { branchId: actor.branchId, active: true },
        select: { id: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
    };
  }
  @Requires("audit.read") @Get("admin/audit") async history(
    @Actor() actor: StaffPrincipal,
    @Query() query: unknown,
  ) {
    const { q, offset, limit } = branchAdminQuery.parse(query);
    const text = { contains: q, mode: "insensitive" as const };
    const where = {
      actor: { branchId: actor.branchId },
      ...(q && {
        OR: [
          { actor: { name: text } },
          { action: text },
          { entityType: text },
          ...(z.uuid().safeParse(q).success ? [{ entityId: q }] : []),
        ],
      }),
    };
    const [items, total] = await this.db.$transaction(
      [
        this.db.auditEvent.findMany({
          where,
          skip: offset,
          take: limit,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            action: true,
            entityType: true,
            entityId: true,
            createdAt: true,
            actorId: true,
            actor: { select: { name: true } },
          },
        }),
        this.db.auditEvent.count({ where }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items,
      total,
      offset,
      limit,
      hasMore: offset + items.length < total,
    };
  }
}
