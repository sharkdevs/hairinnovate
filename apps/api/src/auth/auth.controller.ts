import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Param,
  Query,
  Req,
  UnauthorizedException,
  ForbiddenException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { randomBytes } from "node:crypto";
import type { Request } from "express";
import type { StaffPrincipal } from "@hair/contracts";
import { canonicalPhone } from "@hair/shared";
import { branchAdminQuery, login } from "@hair/validation";
import { z } from "zod";
import { Db } from "../db";
import {
  Actor,
  bearer,
  projectUser,
  Public,
  Requires,
  userInclude,
} from "./access";
import {
  hashPassword,
  tokenHash,
  validTotpStep,
  verifyPassword,
} from "./password";
const throttle = { default: { limit: 8, ttl: 60000 } };
const assignableTo = (actor: StaffPrincipal) => ({
  permissions: { every: { permission: { code: { in: actor.permissions } } } },
});
function issued() {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: tokenHash(token),
    expiresAt: new Date(Date.now() + 8 * 3600000),
  };
}
@ApiTags("Identity")
@ApiBearerAuth()
@Controller()
export class AuthController {
  constructor(@Inject(Db) private db: Db) {}
  @Public()
  @Post("auth/login")
  @HttpCode(200)
  @Throttle(throttle)
  async signIn(@Body() body: unknown) {
    const input = login.parse(body);
    const user = await this.db.user.findUnique({
      where: { email: input.email },
      include: userInclude,
    });
    if (
      !(await verifyPassword(input.password, user?.passwordHash)) ||
      !user?.active ||
      !user.branch.active
    )
      throw new UnauthorizedException("Invalid credentials");
    const principal = projectUser(user);
    const protectedRole = principal.permissions.some((p) =>
      [
        "users.manage",
        "payments.refund",
        "prices.edit",
        "credit.approve",
      ].includes(p),
    );
    const keys: Record<string, string> = process.env.STAFF_MFA_KEYS
      ? z
          .record(z.string(), z.string())
          .parse(JSON.parse(process.env.STAFF_MFA_KEYS))
      : {};
    const key = keys[user.id],
      requireMfa =
        !!key ||
        (!["local", "test"].includes(process.env.APP_ENV ?? "") &&
          protectedRole);
    const step = requireMfa ? validTotpStep(key ?? "", input.otp ?? "") : null;
    if (requireMfa && step === null)
      throw new UnauthorizedException("Authenticator code required");
    const { token, ...session } = issued();
    await this.db.$transaction(async (tx) => {
      const current = await tx.$queryRaw<
        { active: boolean; accessVersion: number; passwordHash: string }[]
      >`SELECT active, "accessVersion", "passwordHash" FROM "User" WHERE id=${user.id}::uuid FOR UPDATE`;
      if (
        !current[0]?.active ||
        current[0].accessVersion !== user.accessVersion ||
        current[0].passwordHash !== user.passwordHash
      )
        throw new UnauthorizedException("Sign in again");
      if (step !== null) {
        const inserted = await tx.usedMfaStep.createMany({
          data: [{ userId: user.id, step }],
          skipDuplicates: true,
        });
        if (!inserted.count)
          throw new UnauthorizedException("Invalid authenticator code");
      }
      await tx.staffSession.create({ data: { ...session, userId: user.id } });
    });
    return { token, user: principal };
  }
  @Requires() @Get("me") me(@Actor() user: StaffPrincipal) {
    return user;
  }
  @Requires()
  @Post("auth/logout")
  @HttpCode(204)
  async logout(@Req() req: Request) {
    await this.db.staffSession.updateMany({
      where: { tokenHash: tokenHash(bearer(req)) },
      data: { revokedAt: new Date() },
    });
  }
  @Public()
  @Post("store/auth/login")
  @HttpCode(200)
  @Throttle(throttle)
  async buyerLogin(@Body() body: unknown) {
    const data = z
      .strictObject({
        phone: z.string().max(48),
        password: z.string().min(1).max(256),
      })
      .parse(body);
    const phone = canonicalPhone(data.phone);
    const buyer = phone
      ? await this.db.customer.findUnique({ where: { phone } })
      : null;
    if (!(await verifyPassword(data.password, buyer?.passwordHash)) || !buyer)
      throw new UnauthorizedException("Invalid credentials");
    const { token, ...session } = issued();
    await this.db.customerSession.create({
      data: { customerId: buyer.id, ...session },
    });
    return { token, customer: { id: buyer.id, name: buyer.name } };
  }
  @Public()
  @Get("store/me")
  async buyerMe(@Req() req: Request) {
    const row = await this.db.customerSession.findFirst({
      where: {
        tokenHash: tokenHash(bearer(req)),
        expiresAt: { gt: new Date() },
      },
      select: { customer: { select: { id: true, name: true } } },
    });
    if (!row) throw new UnauthorizedException();
    return row.customer;
  }
  @Public()
  @Post("store/auth/logout")
  @HttpCode(204)
  async buyerLogout(@Req() req: Request) {
    await this.db.customerSession.deleteMany({
      where: { tokenHash: tokenHash(bearer(req)) },
    });
  }
  @Requires("users.manage")
  @Get("admin/users")
  async users(@Actor() staff: StaffPrincipal, @Query() query: unknown) {
    const { q, offset, limit } = branchAdminQuery.parse(query);
    const text = { contains: q, mode: "insensitive" as const };
    const where = {
      branchId: staff.branchId,
      ...(q && {
        OR: [
          { name: text },
          { email: text },
          { roles: { some: { role: { code: text } } } },
        ],
      }),
    };
    const [rows, total, roles] = await this.db.$transaction(
      [
        this.db.user.findMany({
          where,
          skip: offset,
          take: limit,
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: {
            id: true,
            name: true,
            email: true,
            active: true,
            roles: {
              orderBy: { role: { code: "asc" } },
              select: { role: { select: { code: true } } },
            },
          },
        }),
        this.db.user.count({ where }),
        this.db.role.findMany({
          where: assignableTo(staff),
          orderBy: { code: "asc" },
          select: { code: true },
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      items: rows.map(({ roles, ...person }) => ({
        ...person,
        roles: roles.map(({ role }) => role.code),
      })),
      assignableRoles: roles
        .map(({ code }) => code)
        .filter((code) => code.length > 0 && code.length <= 50),
      total,
      offset,
      limit,
      hasMore: offset + rows.length < total,
    };
  }
  @Requires("users.manage")
  @Post("admin/users")
  async createUser(@Actor() actor: StaffPrincipal, @Body() body: unknown) {
    const data = z
      .strictObject({
        name: z.string().trim().min(1).max(120),
        email: z.email().max(254),
        password: z.string().min(14).max(256),
        role: z.string().min(1).max(50),
      })
      .parse(body);
    const role = await this.db.role.findFirst({
      where: { code: data.role, ...assignableTo(actor) },
      select: { id: true, code: true },
    });
    if (!role) throw new ForbiddenException();
    const passwordHash = await hashPassword(data.password);
    return this.db.$transaction(async (tx) => {
      const { id } = await tx.user.create({
        data: {
          name: data.name,
          email: data.email.toLowerCase(),
          passwordHash,
          branchId: actor.branchId,
          roles: { create: { roleId: role.id } },
        },
        select: { id: true },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "UserCreated",
          entityType: "User",
          entityId: id,
          details: { role: role.code },
        },
      });
      return { id };
    });
  }
  @Requires("users.manage")
  @Patch("admin/users/:id")
  async changeAccess(
    @Actor() actor: StaffPrincipal,
    @Param("id") param: string,
    @Body() body: unknown,
  ) {
    const id = z.uuid().parse(param),
      { active } = z.strictObject({ active: z.boolean() }).parse(body);
    if (id === actor.id)
      throw new BadRequestException("Cannot change your own active status");
    return this.db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id, branchId: actor.branchId },
        data: { active, accessVersion: { increment: 1 } },
      });
      if (!active)
        await tx.staffSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "UserAccessChanged",
          entityType: "User",
          entityId: id,
          details: { active },
        },
      });
      return { id, active };
    });
  }
}
