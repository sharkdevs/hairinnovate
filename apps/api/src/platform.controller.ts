import { Controller, Get, Inject, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { branchAdminQuery } from "@hair/validation";
import { z } from "zod";
import { Db } from "./db";
import { Actor, Public, Requires } from "./auth/access";
import { Endpoint, itemsOf, objectOf, pagedOf, uuidSchema } from "./openapi";
import type { StaffPrincipal } from "@hair/contracts";
const count = { type: "integer", minimum: 0, nullable: true } as const;
@ApiTags("Platform")
@Controller()
export class PlatformController {
  constructor(@Inject(Db) private db: Db) {}
  @Endpoint("Check that the API and database are up", {
    description:
      "Runs a trivial database query. Use it for load balancer and uptime probes; it exposes no data.",
    response: objectOf({ status: { type: "string", enum: ["ok"] } }),
    ok: "The API can reach its database.",
    errors: [[500, "The database cannot be reached."]],
  })
  @Public()
  @Get("health")
  async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { status: "ok" };
  }
  @Endpoint("Show the staff dashboard counts", {
    description:
      "Counts for the caller's own branch. A count is `null` when the caller lacks the permission to see it: `catalogue.read` for products, `orders.read` for orders, `services.manage` or `services.work` for open jobs (technicians only count jobs assigned to them) and `inventory.read` for locations.",
    response: objectOf({
      products: count,
      orders: count,
      openJobs: count,
      locations: count,
    }),
  })
  @Requires()
  @Get("admin/dashboard")
  async dashboard(@Actor() user: StaffPrincipal) {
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
  @Endpoint("List active locations in the caller's branch", {
    description: "Active stock locations of the caller's branch, by name.",
    response: itemsOf(
      objectOf({
        id: uuidSchema,
        name: { type: "string" },
        code: { type: "string", example: "NBO-SHOP" },
      }),
    ),
  })
  @Requires()
  @Get("admin/locations")
  async locations(@Actor() actor: StaffPrincipal) {
    return {
      items: await this.db.location.findMany({
        where: { branchId: actor.branchId, active: true },
        select: { id: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
    };
  }
  @Endpoint("Search the audit history", {
    description:
      "Audit events written by staff in the caller's branch, newest first. The search text matches the actor's name, the action, the entity type, or an exact entity id.",
    query: branchAdminQuery,
    queryNotes: {
      q: "Case-insensitive text, or an entity UUID.",
      offset: "Events to skip.",
      limit: "Maximum events to return.",
    },
    response: pagedOf(
      objectOf({
        id: uuidSchema,
        action: { type: "string", example: "ProductUpdated" },
        entityType: { type: "string", example: "Product" },
        entityId: { type: "string" },
        createdAt: { type: "string", format: "date-time" },
        actorId: { ...uuidSchema, nullable: true },
        actor: objectOf({ name: { type: "string" } }),
      }),
    ),
    errors: [400],
  })
  @Requires("audit.read")
  @Get("admin/audit")
  async history(@Actor() actor: StaffPrincipal, @Query() query: unknown) {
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
