import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import type { INestApplication } from "@nestjs/common";
import { makeApp } from "../../apps/api/src/application";
import { list as orderFilters } from "../../apps/api/src/commerce/input";
import { Db } from "../../apps/api/src/db";
import { assertTestEnvironment } from "../../scripts/test-environment";

let app: INestApplication, base: string, db: Db, admin: string, sales: string;
async function request(
  path: string,
  token?: string,
  method = "GET",
  body?: unknown,
) {
  return fetch(`${base}/${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function login(email: string) {
  const res = await request("auth/login", undefined, "POST", {
    email,
    password: process.env.SEED_PASSWORD,
  });
  assert.equal(res.status, 200);
  return (await res.json()).token as string;
}
before(async () => {
  assertTestEnvironment(process.env);
  app = await makeApp();
  await app.listen(0, "127.0.0.1");
  base = `${await app.getUrl()}/api/v1`;
  db = app.get(Db);
  admin = await login("admin@example.test");
  sales = await login("sales@example.test");
});
after(async () => {
  if (app) await app.close();
});
test("staff and customer sessions cannot cross boundaries, logout revokes immediately", async () => {
  const response = await request("store/auth/login", undefined, "POST", {
    phone: "0700 000 901",
    password: process.env.SEED_PASSWORD,
  });
  assert.equal(response.status, 200);
  const { token } = await response.json();
  assert.equal((await request("me", token)).status, 401);
  assert.equal((await request("store/me", sales)).status, 401);
  assert.equal((await request("store/me", token)).status, 200);
  assert.equal((await request("store/auth/logout", token, "POST")).status, 204);
  assert.equal((await request("store/me", token)).status, 401);
  assert.equal(
    (await request("admin/inventory/adjustments", sales, "POST", {})).status,
    403,
  );
  const who = await (await request("me", admin)).json();
  assert.ok(!("passwordHash" in who));
  // Display context is the actor's own branch name and role codes, nothing about other accounts.
  const branch = await db.branch.findUniqueOrThrow({
    where: { id: who.branchId },
  });
  assert.equal(who.branchName, branch.name);
  assert.deepEqual(who.roles, ["admin"]);
  assert.deepEqual((await (await request("me", sales)).json()).roles, [
    "sales",
  ]);
});
test("disabled staff lose active access, including after reactivation", async () => {
  const email = `check-${randomUUID()}@example.test`;
  const created = await request("admin/users", admin, "POST", {
    name: "Role check",
    email,
    password: process.env.SEED_PASSWORD,
    role: "sales",
  });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const token = await login(email);
  assert.equal((await request("me", token)).status, 200);
  assert.equal(
    (await request(`admin/users/${id}`, admin, "PATCH", { active: false }))
      .status,
    200,
  );
  assert.equal((await request("me", token)).status, 401);
  await request(`admin/users/${id}`, admin, "PATCH", { active: true });
  assert.equal((await request("me", token)).status, 401);
});
test("branch staff and audit searches page through ties beyond 100 without exposing private fields", async () => {
  const tag = randomUUID();
  const { branchId } = await (await request("me", admin)).json();
  const { organisationId } = await db.branch.findUniqueOrThrow({
    where: { id: branchId },
  });
  const other = await db.branch.create({
    data: { code: tag, name: "Synthetic other branch", organisationId },
  });
  const ids = Array.from({ length: 102 }, () => randomUUID()).sort();
  const name = `Directory ${tag}`;
  await db.user.createMany({
    data: ids.map((id, i) => ({
      id,
      branchId: i === 101 ? other.id : branchId,
      name,
      email: `${id}@example.test`,
      passwordHash: "synthetic-no-login",
    })),
  });
  const createdAt = new Date("2025-01-01T12:00:00Z");
  await db.auditEvent.createMany({
    data: ids.map((id) => ({
      id,
      actorId: id,
      action: "DirectoryChecked",
      entityType: "User",
      entityId: id,
      createdAt,
      details: { privateNote: "Not for the audit list" },
    })),
  });
  for (const [path, expected] of [
    ["admin/users", ids.slice(0, 101)],
    ["admin/audit", ids.slice(0, 101).reverse()],
  ] as const) {
    const url = `${path}?q=${encodeURIComponent(name.toLowerCase())}`;
    const first = await (await request(url, admin)).json();
    assert.equal(first.total, 101);
    assert.equal(first.items.length, 100);
    assert.equal(first.hasMore, true);
    assert.deepEqual(
      first.items.map((row: { id: string }) => row.id),
      expected.slice(0, 100),
    );
    const last = await (await request(`${url}&offset=100`, admin)).json();
    assert.equal(last.hasMore, false);
    assert.deepEqual(
      last.items.map((row: { id: string }) => row.id),
      expected.slice(100),
    );
    assert.equal((await request(`${url}&limit=101`, admin)).status, 400);
    assert.equal((await request(url, sales)).status, 403);
  }
  const event = await (await request(`admin/audit?q=${ids[0]}`, admin)).json();
  assert.deepEqual(event.items, [
    {
      id: ids[0],
      actorId: ids[0],
      actor: { name },
      action: "DirectoryChecked",
      entityType: "User",
      entityId: ids[0],
      createdAt: createdAt.toISOString(),
    },
  ]);
  assert.equal(
    (
      await request(`admin/users/${ids[101]}`, admin, "PATCH", {
        active: false,
      })
    ).status,
    404,
  );
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: ids[101] } })).active,
    true,
  );
});

test("staff creation offers only assignable roles and rejects direct higher-role and self-change requests", async () => {
  const tag = randomUUID();
  const { branchId } = await (await request("me", admin)).json();
  const role = await db.role.create({
    data: {
      code: `limited-${tag}`,
      permissions: {
        create: { permission: { connect: { code: "users.manage" } } },
      },
    },
  });
  const seeded = await db.user.findUniqueOrThrow({
    where: { email: "admin@example.test" },
    select: { passwordHash: true },
  });
  const user = await db.user.create({
    data: {
      ...seeded,
      email: `${tag}@example.test`,
      name: "Limited directory manager",
      branchId,
      roles: { create: { roleId: role.id } },
    },
  });
  const token = await login(user.email);
  const directory = await (
    await request(`admin/users?q=${user.email}`, token)
  ).json();
  assert.ok(directory.assignableRoles.includes(role.code));
  assert.ok(!directory.assignableRoles.includes("admin"));
  assert.deepEqual(directory.items, [
    {
      id: user.id,
      name: user.name,
      email: user.email,
      active: true,
      roles: [role.code],
    },
  ]);
  // A role correction stays inside the caller's assignable set and never uses an elevated role.
  assert.ok(!directory.correctableRoles.includes(role.code));
  assert.ok(!directory.correctableRoles.includes("sales"));
  const colleague = await db.user.create({
    data: {
      name: "Synthetic sales colleague",
      email: `sales-${tag}@example.test`,
      branchId,
      passwordHash: "synthetic-no-login",
      roles: { create: { role: { connect: { code: "sales" } } } },
    },
  });
  assert.equal(
    (
      await request(`admin/users/${colleague.id}/role`, token, "PUT", {
        expectedRole: "sales",
        role: "cashier",
      })
    ).status,
    403,
  );
  assert.deepEqual(
    await db.userRole.findMany({
      where: { userId: colleague.id },
      select: { role: { select: { code: true } } },
    }),
    [{ role: { code: "sales" } }],
  );
  const payload = {
    name: "Synthetic new staff",
    email: `new-${tag}@example.test`,
    password: process.env.SEED_PASSWORD,
  };
  assert.equal(
    (await request("admin/users", token, "POST", { ...payload, role: "admin" }))
      .status,
    403,
  );
  assert.equal(
    (
      await request("admin/users", token, "POST", {
        ...payload,
        role: role.code,
      })
    ).status,
    201,
  );
  assert.equal(
    (await request(`admin/users/${user.id}`, token, "PATCH", { active: false }))
      .status,
    400,
  );
});

test("an administrator corrects a colleague's single ordinary role once, ending old access, and cannot self-edit, elevate or overwrite a newer change", async () => {
  const tag = randomUUID();
  const self = await (await request("me", admin)).json();
  const email = `role-${tag}@example.test`;
  const created = await request("admin/users", admin, "POST", {
    name: `Role correction ${tag}`,
    email,
    password: process.env.SEED_PASSWORD,
    role: "sales",
  });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const old = await login(email);
  assert.equal((await request("admin/orders", old)).status, 200);

  const directory = await (await request(`admin/users?q=${tag}`, admin)).json();
  assert.deepEqual(
    directory.items.map((row: { roles: string[] }) => row.roles),
    [["sales"]],
  );
  for (const code of [
    "sales",
    "cashier",
    "inventory",
    "technician",
    "reception",
    "procurement",
    "support",
  ])
    assert.ok(directory.correctableRoles.includes(code), code);
  for (const code of ["admin", "manager"]) {
    assert.ok(directory.assignableRoles.includes(code), code);
    assert.ok(!directory.correctableRoles.includes(code), code);
  }

  const { organisationId } = await db.branch.findUniqueOrThrow({
    where: { id: self.branchId },
  });
  const other = await db.branch.create({
    data: {
      code: `role-${tag}`,
      name: "Synthetic other branch",
      organisationId,
    },
  });
  const fixture = (suffix: string, codes: string[], branchId = self.branchId) =>
    db.user.create({
      data: {
        name: `Role fixture ${suffix} ${tag}`,
        email: `${suffix}-${tag}@example.test`,
        branchId,
        passwordHash: "synthetic-no-login",
        roles: {
          create: codes.map((code) => ({ role: { connect: { code } } })),
        },
      },
      select: { id: true },
    });
  const multi = await fixture("multi", ["sales", "cashier"]);
  const privileged = await fixture("manager", ["manager"]);
  const outsider = await fixture("outsider", ["sales"], other.id);

  const put = (target: string, body: unknown, token = admin) =>
    request(`admin/users/${target}/role`, token, "PUT", body);
  const rolesOf = async (userId: string) =>
    (
      await db.userRole.findMany({
        where: { userId },
        select: { role: { select: { code: true } } },
      })
    )
      .map(({ role }) => role.code)
      .sort();
  const state = async () => ({
    roles: await rolesOf(id),
    user: await db.user.findUniqueOrThrow({
      where: { id },
      select: { active: true, accessVersion: true },
    }),
    open: await db.staffSession.count({
      where: { userId: id, revokedAt: null },
    }),
    audits: await db.auditEvent.findMany({
      where: { entityId: id, action: "UserRoleChanged" },
      select: { actorId: true, details: true },
    }),
  });
  const before = await state();
  assert.deepEqual(before.roles, ["sales"]);
  assert.equal(before.user.active, true);
  assert.equal(before.open, 1);
  assert.deepEqual(before.audits, []);

  const change = { expectedRole: "sales", role: "inventory" };
  for (const [target, body, token, status] of [
    [self.id, { expectedRole: "admin", role: "sales" }, admin, 400],
    [id, { expectedRole: "sales", role: "sales" }, admin, 400],
    [id, { expectedRole: "sales" }, admin, 400],
    [id, { ...change, active: false }, admin, 400],
    ["not-a-uuid", change, admin, 400],
    [id, change, sales, 403],
    [id, { expectedRole: "sales", role: "manager" }, admin, 403],
    [id, { expectedRole: "sales", role: "admin" }, admin, 403],
    [id, { expectedRole: "sales", role: `missing-${tag}` }, admin, 403],
    [multi.id, change, admin, 403],
    [privileged.id, { expectedRole: "manager", role: "inventory" }, admin, 403],
    [outsider.id, change, admin, 404],
    [id, { expectedRole: "cashier", role: "inventory" }, admin, 409],
  ] as const)
    assert.equal(
      (await put(target, body, token)).status,
      status,
      `${status}: ${JSON.stringify(body)}`,
    );
  assert.deepEqual(await state(), before);
  assert.deepEqual(await rolesOf(multi.id), ["cashier", "sales"]);
  assert.deepEqual(await rolesOf(privileged.id), ["manager"]);
  assert.deepEqual(await rolesOf(outsider.id), ["sales"]);
  assert.deepEqual(await rolesOf(self.id), ["admin"]);
  assert.equal((await request("me", old)).status, 200);

  // Two submissions made from the same page at once: one applies, the other is told to reload.
  const racing = await Promise.all(
    ["inventory", "technician"].map(async (role) => {
      const response = await put(id, { expectedRole: "sales", role });
      return { role, status: response.status, body: await response.json() };
    }),
  );
  assert.deepEqual(racing.map((r) => r.status).sort(), [200, 409]);
  const winner = racing.find((r) => r.status === 200)!;
  assert.deepEqual(winner.body, { id, role: winner.role });
  assert.deepEqual(await state(), {
    roles: [winner.role],
    user: { active: true, accessVersion: before.user.accessVersion + 1 },
    open: 0,
    audits: [{ actorId: self.id, details: { from: "sales", to: winner.role } }],
  });
  assert.equal((await request("me", old)).status, 401);

  const fresh = await login(email);
  const who = await (await request("me", fresh)).json();
  assert.deepEqual(who.roles, [winner.role]);
  const granted = await db.rolePermission.findMany({
    where: { role: { code: winner.role } },
    select: { permission: { select: { code: true } } },
  });
  assert.deepEqual(
    who.permissions,
    granted.map(({ permission }) => permission.code).sort(),
  );
  assert.equal((await request("admin/orders", fresh)).status, 403);

  // A disabled account can be corrected and stays disabled.
  assert.equal(
    (await request(`admin/users/${id}`, admin, "PATCH", { active: false }))
      .status,
    200,
  );
  const disabled = await state();
  assert.equal(
    (await put(id, { expectedRole: winner.role, role: "cashier" })).status,
    200,
  );
  const after = await state();
  assert.deepEqual(after.roles, ["cashier"]);
  assert.deepEqual(after.user, {
    active: false,
    accessVersion: disabled.user.accessVersion + 1,
  });
  assert.equal(after.audits.length, 2);
  assert.equal((await request("me", fresh)).status, 401);
});

test("catalogue draft, publication, repricing, archiving and audit cross the actual HTTP boundary", async () => {
  const key = randomUUID();
  const cat = await request("admin/categories", admin, "POST", {
    slug: `test-${key}`,
    name: "Synthetic",
  });
  assert.equal(cat.status, 201);
  const { id: categoryId } = await cat.json();
  const body = {
    name: "Synthetic listing",
    slug: `sample-${key}`,
    description: "Fixture",
    categoryId,
    variants: [{ sku: key, price: "91.23", attributes: { Length: "Test" } }],
  };
  assert.equal(
    (await request("admin/products", sales, "POST", body)).status,
    403,
  );
  const created = await request("admin/products", admin, "POST", body);
  assert.equal(created.status, 201);
  const { id, variants } = await created.json();
  assert.equal((await request(`store/products/${body.slug}`)).status, 404);
  assert.equal(
    (
      await request(`admin/products/${id}`, admin, "PATCH", {
        published: true,
        variants: [{ id: variants[0].id, price: "92.34" }],
      })
    ).status,
    200,
  );
  const product = await (await request(`store/products/${body.slug}`)).json();
  assert.equal(product.variants[0].price, "92.34");
  assert.deepEqual(product.variants[0].attributes, { Length: "Test" });
  const renamed = await request(`admin/products/${id}`, admin, "PATCH", {
    name: "Renamed fixture",
  });
  assert.equal(renamed.status, 200);
  assert.equal(
    (await (await request(`store/products/${body.slug}`)).json()).name,
    "Renamed fixture",
  );
  for (const field of ["balances", "unitCost", "cost", "barcode"])
    assert.ok(!(field in product.variants[0]));
  const evt = await db.auditEvent.findFirstOrThrow({
    where: { action: "VariantPriceChanged", entityId: variants[0].id },
  });
  await assert.rejects(
    db.auditEvent.update({ where: { id: evt.id }, data: { action: "Edited" } }),
  );
  assert.equal(
    (await request(`admin/products/${id}`, admin, "DELETE")).status,
    200,
  );
  assert.equal((await request(`store/products/${body.slug}`)).status, 404);
});
test("the published API indexes core paths", async () => {
  const spec = await (await request("openapi.json")).json();
  for (const path of [
    "/api/v1/store/products",
    "/api/v1/auth/login",
    "/api/v1/checkout",
    "/api/v1/admin/service-jobs",
    "/api/v1/admin/inventory",
    "/api/v1/admin/orders",
    "/api/v1/admin/users/{id}/role",
  ])
    assert.ok(spec.paths[path], path);
  const correction = spec.paths["/api/v1/admin/users/{id}/role"].put;
  assert.deepEqual(
    correction.requestBody.content["application/json"].schema.required.sort(),
    ["expectedRole", "role"],
  );
  for (const status of ["200", "400", "403", "404", "409"])
    assert.ok(correction.responses[status], status);
  assert.ok(
    spec.paths["/api/v1/admin/users"].get.responses["200"].content[
      "application/json"
    ].schema.required.includes("correctableRoles"),
  );
  // Every filter the order validator accepts is published with its actual bounds and statuses.
  const statuses = orderFilters.shape.status.unwrap().options;
  assert.equal(statuses.length, 9);
  const filters = Object.fromEntries(
    spec.paths["/api/v1/admin/orders"].get.parameters
      .filter((p: { in: string }) => p.in === "query")
      .map((p: { name: string; required: boolean; schema: unknown }) => [
        p.name,
        { required: p.required, schema: p.schema },
      ]),
  );
  assert.deepEqual(
    Object.keys(filters).sort(),
    Object.keys(orderFilters.shape).sort(),
  );
  assert.deepEqual(filters, {
    reference: {
      required: false,
      schema: { type: "string", minLength: 1, maxLength: 64 },
    },
    status: {
      required: false,
      schema: { type: "string", enum: statuses },
    },
    offset: {
      required: false,
      schema: { type: "integer", minimum: 0, maximum: 100000, default: 0 },
    },
    limit: {
      required: false,
      schema: { type: "integer", minimum: 1, maximum: 100, default: 30 },
    },
  });
  const orders = (query: string) => request(`admin/orders?${query}`, admin);
  const edge = `reference=${"x".repeat(64)}&status=CANCELLED&offset=100000&limit=100`;
  assert.equal((await orders(edge)).status, 200);
  for (const query of [
    `reference=${"x".repeat(65)}`,
    "status=DRAFT",
    "offset=100001",
    "limit=0",
    "limit=101",
  ])
    assert.equal((await orders(query)).status, 400, query);
});

test("texture discovery and search expose only matching active, published options", async () => {
  const key = randomUUID();
  const categories = await (await request("store/categories")).json();
  const categoryId = categories.items[0].id;
  const texture = `Texture ${key}`;
  const hidden = `Private ${key}`;
  const created = await request("admin/products", admin, "POST", {
    name: "Synthetic texture study",
    slug: `texture-${key}`,
    description: "",
    categoryId,
    published: true,
    variants: [
      { sku: `wave-${key}`, price: "59.00", attributes: { Texture: texture } },
      { sku: `other-${key}`, price: "1.00", attributes: { Texture: "Other" } },
      {
        sku: `hidden-${key}`,
        price: "2.00",
        active: false,
        attributes: { Texture: hidden },
      },
    ],
  });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  try {
    const options = async () => {
      const facets = await request("store/textures");
      assert.equal(facets.status, 200);
      return (await facets.json()).items.map(
        (entry: { name: string }) => entry.name,
      );
    };
    const names = await options();
    assert.ok(names.includes(texture));
    assert.ok(!names.includes(hidden));
    const result = await request(
      `store/products?texture=${encodeURIComponent(texture)}&q=study`,
    );
    assert.equal(result.status, 200);
    const { items, total } = await result.json();
    assert.equal(total, 1);
    assert.deepEqual(
      items[0].variants.map((v: { price: string }) => v.price),
      ["59.00"],
    );
    assert.equal(
      (
        await request(`admin/products/${id}`, admin, "PATCH", {
          published: false,
        })
      ).status,
      200,
    );
    assert.ok(!(await options()).includes(texture));
    assert.equal(
      (
        await (
          await request(`store/products?texture=${encodeURIComponent(texture)}`)
        ).json()
      ).total,
      0,
    );
  } finally {
    await request(`admin/products/${id}`, admin, "DELETE");
  }
});
