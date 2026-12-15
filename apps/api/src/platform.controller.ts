import { Controller, Get, Inject } from "@nestjs/common";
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
  ) {
    return {
      items: await this.db.auditEvent.findMany({
        where: { actor: { branchId: actor.branchId } },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          actorId: true,
        },
      }),
    };
  }
}
