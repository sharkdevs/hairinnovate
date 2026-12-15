import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import type { INestApplication } from "@nestjs/common";
import { makeApp } from "../../apps/api/src/application";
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
  ])
    assert.ok(spec.paths[path], path);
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
