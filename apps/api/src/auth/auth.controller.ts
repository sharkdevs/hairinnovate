import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Patch,
  Post,
  Put,
  Param,
  Query,
  Req,
  UnauthorizedException,
  ForbiddenException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiTags } from "@nestjs/swagger";
import { randomBytes } from "node:crypto";
import type { Request } from "express";
import type { StaffPrincipal } from "@hair/contracts";
import { canonicalPhone } from "@hair/shared";
import { branchAdminQuery, login } from "@hair/validation";
import { z } from "zod";
import { Db } from "../db";
import {
  Endpoint,
  listOf,
  objectOf,
  pagedOf,
  uuidParam,
  uuidSchema,
} from "../openapi";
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
const staffPrincipal = objectOf(
  {
    id: uuidSchema,
    email: { type: "string", format: "email" },
    name: { type: "string" },
    branchId: uuidSchema,
    branchName: { type: "string", description: "Display only." },
    roles: listOf({ type: "string", example: "manager" }),
    permissions: listOf({ type: "string", example: "orders.read" }),
  },
  [],
  "The signed-in staff member. Access decisions use `permissions`, never `roles`.",
);
const sessionToken = {
  type: "string",
  description:
    "Opaque session token (43 URL-safe characters). Treat it as a secret; it is valid for 8 hours or until sign-out.",
} as const;
const customerSummary = objectOf({ id: uuidSchema, name: { type: "string" } });
const signInLimit =
  "Sign-in is limited to 8 attempts per minute per client, tighter than the global limit.";
const assignableTo = (actor: StaffPrincipal) => ({
  permissions: { every: { permission: { code: { in: actor.permissions } } } },
});
// Administrative or elevated access: the permissions that need MFA at sign-in outside local and
// test, plus organisation administration. A role correction never moves an account into or out of them.
const elevated = [
  "users.manage",
  "payments.refund",
  "prices.edit",
  "credit.approve",
  "organisation.manage",
];
const roleGrants = {
  code: true,
  permissions: { select: { permission: { select: { code: true } } } },
} as const;
type RoleGrants = {
  code: string;
  permissions: { permission: { code: string } }[];
};
// Correctable: assignable by the actor (they hold every permission it grants) and not elevated.
function correctable(actor: StaffPrincipal, role: RoleGrants) {
  const granted = role.permissions.map(({ permission }) => permission.code);
  return (
    role.code.length > 0 &&
    role.code.length <= 50 &&
    granted.every((code) => actor.permissions.includes(code)) &&
    !granted.some((code) => elevated.includes(code))
  );
}
const roleChange = z.strictObject({
  expectedRole: z.string().min(1).max(50),
  role: z.string().min(1).max(50),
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
@Controller()
export class AuthController {
  constructor(@Inject(Db) private db: Db) {}
  @Endpoint("Sign in as staff", {
    description: `Exchanges a staff email and password for a session token. Accounts with an authenticator key, and accounts holding a protected permission outside local and test environments, must also send a current \`otp\`. ${signInLimit}`,
    body: login,
    response: objectOf({ token: sessionToken, user: staffPrincipal }),
    ok: "Signed in. Send the token as `Authorization: Bearer <token>`.",
    errors: [
      [400, "The body is malformed."],
      [
        401,
        "Wrong credentials, inactive account or branch, or a missing or reused authenticator code.",
      ],
      [429, signInLimit],
    ],
  })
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
  @Endpoint("Show the signed-in staff member", {
    description:
      "Returns the caller's own identity, branch, roles and permissions.",
    response: staffPrincipal,
  })
  @Requires()
  @Get("me")
  me(@Actor() user: StaffPrincipal) {
    return user;
  }
  @Endpoint("Sign out of the staff session", {
    description:
      "Revokes the session behind the bearer token immediately; the token cannot be used again.",
    ok: "Signed out.",
  })
  @Requires()
  @Post("auth/logout")
  @HttpCode(204)
  async logout(@Req() req: Request) {
    await this.db.staffSession.updateMany({
      where: { tokenHash: tokenHash(bearer(req)) },
      data: { revokedAt: new Date() },
    });
  }
  @Endpoint("Sign in as a customer", {
    description: `Exchanges the phone number and password of a customer account for a customer session token (used for the storefront and trade pricing). ${signInLimit}`,
    body: objectOf({
      phone: {
        type: "string",
        maxLength: 48,
        description: "Phone number on the customer account.",
        example: "0700 000 000",
      },
      password: { type: "string", minLength: 1, maxLength: 256 },
    }),
    response: objectOf({ token: sessionToken, customer: customerSummary }),
    ok: "Signed in. Send the token as `Authorization: Bearer <token>`.",
    errors: [
      [400, "The body is malformed."],
      [401, "Unknown phone number or wrong password."],
      [429, signInLimit],
    ],
  })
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
  @Endpoint("Show the signed-in customer", {
    description:
      "Returns the customer behind an unexpired customer session token.",
    auth: "customer",
    response: customerSummary,
    errors: [[401, "The customer token is missing, malformed or expired."]],
  })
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
  @Endpoint("Sign out of the customer session", {
    description:
      "Deletes the customer session behind the bearer token. Staff tokens are not accepted here.",
    auth: "customer",
    ok: "Signed out.",
    errors: [[401, "The customer token is missing or malformed."]],
  })
  @Public()
  @Post("store/auth/logout")
  @HttpCode(204)
  async buyerLogout(@Req() req: Request) {
    await this.db.customerSession.deleteMany({
      where: { tokenHash: tokenHash(bearer(req)) },
    });
  }
  @Endpoint("List staff accounts in the caller's branch", {
    description:
      "Branch staff with their role codes, plus the roles the caller may assign (a role is assignable only if the caller holds every permission it grants) and the subset that a role correction may use (assignable roles granting none of `users.manage`, `payments.refund`, `prices.edit`, `credit.approve` or `organisation.manage`). The search text matches name, email or role code.",
    query: branchAdminQuery,
    queryNotes: {
      q: "Case-insensitive text matched against name, email and role code.",
      offset: "Accounts to skip.",
      limit: "Maximum accounts to return.",
    },
    response: pagedOf(
      objectOf({
        id: uuidSchema,
        name: { type: "string" },
        email: { type: "string", format: "email" },
        active: { type: "boolean" },
        roles: listOf({ type: "string", example: "cashier" }),
      }),
      undefined,
      {
        assignableRoles: listOf({ type: "string" }),
        correctableRoles: listOf({ type: "string", example: "inventory" }),
      },
    ),
    errors: [400],
  })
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
          select: roleGrants,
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
      correctableRoles: roles
        .filter((role) => correctable(staff, role))
        .map(({ code }) => code),
      total,
      offset,
      limit,
      hasMore: offset + rows.length < total,
    };
  }
  @Endpoint("Create a staff account", {
    description:
      "Creates an active account in the caller's branch with one role. The role must be assignable by the caller (see `assignableRoles` in the staff list). The change is audited.",
    body: objectOf({
      name: { type: "string", minLength: 1, maxLength: 120 },
      email: { type: "string", format: "email", maxLength: 254 },
      password: {
        type: "string",
        format: "password",
        minLength: 14,
        maxLength: 256,
        writeOnly: true,
      },
      role: { type: "string", minLength: 1, maxLength: 50, example: "cashier" },
    }),
    response: objectOf({ id: uuidSchema }),
    ok: "The new account's id.",
    errors: [
      [
        400,
        "The body is malformed or the password is shorter than 14 characters.",
      ],
      [403, "The role does not exist or the caller cannot assign it."],
      [409, "An account with this email already exists."],
    ],
  })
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
  @Endpoint("Activate or deactivate a staff account", {
    description:
      "Changes `active` for an account in the caller's branch and invalidates its access. Deactivating also revokes every open session. A staff member cannot change their own status. The change is audited.",
    params: { id: uuidParam("Staff account id.") },
    body: objectOf({ active: { type: "boolean" } }),
    response: objectOf({ id: uuidSchema, active: { type: "boolean" } }),
    errors: [
      [400, "Malformed id or body, or the caller targeted their own account."],
      [404, "No such account in the caller's branch."],
    ],
  })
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
  @Endpoint("Correct a staff account's role", {
    description:
      "Replaces the single role of another account in the caller's branch with another role from `correctableRoles` in the staff list. The account's current role must also be correctable: accounts with several roles, no role, or an elevated or unassignable role cannot be changed here. Send the role you were shown as `expectedRole`; if the account's role has changed since, nothing changes. The change ends every open session of the account and invalidates sign-ins in progress, so the next sign-in uses the new role. It leaves the account's active status unchanged and is audited with the previous and new role. A staff member cannot change their own role.",
    params: { id: uuidParam("Staff account id.") },
    body: roleChange,
    response: objectOf({
      id: uuidSchema,
      role: { type: "string", example: "inventory" },
    }),
    ok: "The account now holds only the new role.",
    errors: [
      [
        400,
        "Malformed id or body, `role` equals `expectedRole`, or the caller targeted their own account.",
      ],
      [
        403,
        "The new role does not exist or is not correctable by the caller, or the account does not hold exactly one correctable role.",
      ],
      [404, "No such account in the caller's branch."],
      [
        409,
        "The account's role is no longer `expectedRole`; reload the staff list.",
      ],
    ],
  })
  @Requires("users.manage")
  @Put("admin/users/:id/role")
  async changeRole(
    @Actor() actor: StaffPrincipal,
    @Param("id") param: string,
    @Body() body: unknown,
  ) {
    const id = z.uuid().parse(param),
      { expectedRole, role } = roleChange.parse(body);
    if (id === actor.id)
      throw new BadRequestException("Cannot change your own role");
    if (role === expectedRole)
      throw new BadRequestException("Choose a different role");
    return this.db.$transaction(async (tx) => {
      // Locking the account serializes competing corrections, status changes and sign-ins.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "User"
        WHERE id=${id}::uuid AND "branchId"=${actor.branchId}::uuid
        FOR UPDATE`;
      if (!locked.length) throw new NotFoundException();
      const next = await tx.role.findUnique({
        where: { code: role },
        select: { id: true, ...roleGrants },
      });
      if (!next || !correctable(actor, next))
        throw new ForbiddenException("This role cannot be assigned here");
      const held = await tx.userRole.findMany({
        where: { userId: id },
        select: { role: { select: roleGrants } },
      });
      const [current] = held;
      if (held.length !== 1 || !current || !correctable(actor, current.role))
        throw new ForbiddenException("This account's role cannot be changed");
      if (current.role.code !== expectedRole)
        throw new ConflictException("The role has changed; reload the list");
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.create({ data: { userId: id, roleId: next.id } });
      await tx.user.update({
        where: { id },
        data: { accessVersion: { increment: 1 } },
      });
      await tx.staffSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "UserRoleChanged",
          entityType: "User",
          entityId: id,
          details: { from: expectedRole, to: role },
        },
      });
      return { id, role };
    });
  }
}
