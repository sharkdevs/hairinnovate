import {
  applyDecorators,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import type { StaffPrincipal } from "@hair/contracts";
import { Db } from "../db";
import { StaffAccess } from "../openapi";
import { tokenHash } from "./password";

export type { StaffPrincipal };
export const Public = () => SetMetadata("public", true);
// Beyond the guard metadata, this publishes the bearer requirement and permissions in the OpenAPI document.
export const Requires = (...permissions: string[]) =>
  applyDecorators(
    SetMetadata("permissions", permissions),
    StaffAccess(permissions),
  );
type AuthRequest = Request & { staff?: StaffPrincipal };
export const Actor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<AuthRequest>().staff,
);
export function bearer(req: Request) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(
    req.headers.authorization ?? "",
  );
  if (!match) throw new UnauthorizedException();
  return match[1];
}
export const userInclude = {
  branch: true,
  roles: {
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
    },
  },
} satisfies Prisma.UserInclude;
export function projectUser(
  user: Prisma.UserGetPayload<{ include: typeof userInclude }>,
): StaffPrincipal {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    branchId: user.branchId,
    branchName: user.branch.name,
    roles: [...new Set(user.roles.map((r) => r.role.code))].sort(),
    permissions: [
      ...new Set(
        user.roles.flatMap((r) =>
          r.role.permissions.map((p) => p.permission.code),
        ),
      ),
    ].sort(),
  };
}
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private reflector: Reflector,
    @Inject(Db) private db: Db,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const route = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>("public", route)) return true;
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    const session = await this.db.staffSession.findUnique({
      where: { tokenHash: tokenHash(bearer(req)) },
      include: { user: { include: userInclude } },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.user.active ||
      !session.user.branch.active
    )
      throw new UnauthorizedException();
    const staff = projectUser(session.user);
    const required = this.reflector.getAllAndOverride<string[]>(
      "permissions",
      route,
    );
    if (!required || required.some((p) => !staff.permissions.includes(p)))
      throw new ForbiddenException();
    req.staff = staff;
    return true;
  }
}
