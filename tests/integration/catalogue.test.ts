import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { INestApplication } from "@nestjs/common";
import { makeApp } from "../../apps/api/src/application";
import { Db } from "../../apps/api/src/db";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { importLeads } from "../../prisma/import-research";
import { assertTestEnvironment } from "../../scripts/test-environment";

let app: INestApplication, db: Db, base: string, manager: string;
function request(path: string, token?: string, method = "GET", body?: unknown) {
  return fetch(`${base}/${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}
async function read(path: string, token?: string) {
  const response = await request(path, token);
  assert.equal(response.status, 200, path);
  return response.json();
}
async function login(email: string) {
  const response = await request("auth/login", undefined, "POST", {
    email,
    password: process.env.SEED_PASSWORD,
  });
  assert.equal(response.status, 200);
  return (await response.json()).token as string;
}
before(async () => {
  assertTestEnvironment(process.env);
  app = await makeApp();
  await app.listen(0, "127.0.0.1");
  base = `${await app.getUrl()}/api/v1`;
  db = app.get(Db);
  manager = await login("manager@example.test");
});
after(async () => {
  await app?.close();
});

async function listing() {
  const slug = `example-${randomUUID()}`;
  const category = await db.category.create({ data: { slug, name: slug } });
  return {
    name: "Synthetic piece",
    description: "Fixture",
    slug,
    categoryId: category.id,
    variants: [
      { sku: `first-${slug}`, price: "20.50", attributes: { Texture: slug } },
      {
        sku: `second-${slug}`,
        price: "0.00",
        attributes: { Texture: `other-${slug}` },
      },
    ],
  };
}

test("all active options need positive prices at publication and after edits; drafts and inactive options may have zero", async () => {
  const body = await listing();
  const create = (published: boolean) =>
    request("admin/products", manager, "POST", { ...body, published });
  assert.equal((await create(true)).status, 400);
  const draft = await create(false);
  assert.equal(draft.status, 201);
  const { id, variants } = await draft.json();
  const update = (data: object, token = manager) =>
    request(`admin/products/${id}`, token, "PATCH", data);
  assert.equal((await update({ published: true })).status, 400);
  assert.equal((await read(`admin/products/${id}`, manager)).published, false);
  assert.equal(await db.outboxEvent.count({ where: { aggregateId: id } }), 0);
  assert.equal(
    (
      await update({
        published: true,
        variants: [{ id: variants[1].id, active: false }],
      })
    ).status,
    200,
  );
  for (const change of [
    { id: variants[0].id, price: "0" },
    { id: variants[1].id, active: true },
    { sku: `extra-${id}`, price: "0" },
  ])
    assert.equal((await update({ variants: [change] })).status, 400);
  const { branchId, passwordHash } = await db.user.findUniqueOrThrow({
    where: { email: "manager@example.test" },
  });
  const editor = await db.user.create({
    data: {
      name: "Synthetic editor",
      email: `editor-${id}@example.test`,
      branchId,
      passwordHash,
      roles: {
        create: {
          role: {
            create: {
              code: `editor-${id}`,
              permissions: {
                create: {
                  permission: { connect: { code: "catalogue.manage" } },
                },
              },
            },
          },
        },
      },
    },
  });
  const token = await login(editor.email);
  assert.equal(
    (await request("admin/research-leads?kind=SERVICE", token)).status,
    403,
  );
  assert.ok(
    (await read("admin/research-leads", token)).items.every(
      (lead: { kind: string }) => lead.kind === "PRODUCT",
    ),
  );
  assert.equal((await update({ name: "Edited" }, token)).status, 200);
  for (const change of [
    { id: variants[0].id, price: "2" },
    { sku: `other-${id}`, price: "1" },
  ])
    assert.equal((await update({ variants: [change] }, token)).status, 403);
  const item = await read(`store/products/${body.slug}`);
  assert.equal(item.variants.length, 1);
  assert.equal(item.variants[0].price, "20.50");
  assert.equal(
    await db.auditEvent.count({
      where: { entityId: variants[0].id, action: "VariantPriceChanged" },
    }),
    0,
  );
});

test("category archive and reinstatement require management permission and preserve publication and stock", async () => {
  const { variants, ...data } = await listing();
  const product = await db.product.create({
    data: { ...data, published: true, variants: { create: variants[0]! } },
    include: { variants: true },
  });
  const variantId = product.variants[0]!.id;
  const location = await db.location.findUniqueOrThrow({
    where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
  });
  await db.$transaction((tx) =>
    postMovement(tx, {
      variantId,
      locationId: location.id,
      type: "OPENING",
      quantityDelta: 4,
      reason: "Synthetic category lifecycle",
      referenceId: randomUUID(),
    }),
  );
  const balances = () => db.inventoryBalance.findMany({ where: { variantId } });
  const opening = await balances();
  const route = `admin/categories/${data.categoryId}`;
  const update = (body: object, token = manager) =>
    request(route, token, "PATCH", body);
  const detail = `store/products/${data.slug}`;
  const search = `store/products?q=first-${data.slug}&texture=${data.slug}`;
  const indexed = async () => ({
    category: (await read("store/categories")).items.some(
      (c: { id: string }) => c.id === data.categoryId,
    ),
    texture: (await read("store/textures")).items.some(
      (t: { name: string }) => t.name === data.slug,
    ),
  });
  const sales = await login("sales@example.test");
  assert.equal(
    (await request(route, undefined, "PATCH", { archived: true })).status,
    401,
  );
  assert.equal((await update({ archived: true }, sales)).status, 403);
  assert.equal((await update({ slug: "bad/slug" })).status, 400);
  assert.equal(
    (await request("store/products?category=bad%2Fslug")).status,
    400,
  );
  assert.equal((await read(`${search}&category=${data.slug}`)).total, 1);
  const renamed = `new-${data.slug}`;
  assert.equal(
    (await update({ name: "Renamed collection", slug: renamed })).status,
    200,
  );
  assert.equal((await read(`${search}&category=${data.slug}`)).total, 0);
  const visible = await read(detail);
  assert.equal(visible.category.slug, renamed);
  assert.equal(visible.variants[0].available, 4);
  assert.equal(visible.variants[0].price, "20.50");
  assert.deepEqual(await indexed(), { category: true, texture: true });

  assert.equal((await update({ archived: true })).status, 200);
  assert.equal((await update({ archived: false }, sales)).status, 403);
  assert.equal((await request(detail)).status, 404);
  assert.equal((await read(search)).total, 0);
  assert.equal((await read(`${search}&category=${renamed}`)).total, 0);
  assert.deepEqual(await indexed(), { category: false, texture: false });
  const staff = await read(`admin/products/${product.id}`, manager);
  assert.equal(staff.published, true);
  assert.equal(staff.archived, false);
  assert.deepEqual(await balances(), opening);

  assert.equal((await update({ archived: false })).status, 200);
  assert.deepEqual(await read(detail), visible);
  assert.deepEqual((await read(`${search}&category=${renamed}`)).items, [
    visible,
  ]);
  assert.deepEqual(await indexed(), { category: true, texture: true });
  assert.deepEqual(await balances(), opening);
  assert.equal(await db.inventoryMovement.count({ where: { variantId } }), 1);
  assert.equal(
    await db.auditEvent.count({
      where: { entityId: data.categoryId, action: "CategoryUpdated" },
    }),
    3,
  );
});

test("historical zero prices are absent from details, search, counts, categories and textures", async () => {
  const { variants, ...data } = await listing();
  const { id } = await db.product.create({
    data: { ...data, published: true, variants: { create: variants } },
  });
  const detail = `store/products/${data.slug}`;
  const search = `store/products?category=${data.slug}`;
  const textures = async () =>
    (await read("store/textures")).items.map((t: { name: string }) => t.name);
  assert.equal((await read(detail)).variants.length, 1);
  assert.equal((await read(search)).items[0].variants.length, 1);
  assert.equal((await read(`${search}&q=second-${data.slug}`)).total, 0);
  assert.equal((await read(`${search}&texture=other-${data.slug}`)).total, 0);
  assert.ok(!(await textures()).includes(`other-${data.slug}`));
  assert.equal(
    (await read(`admin/products/${id}`, manager)).variants.length,
    2,
  );
  await db.productVariant.updateMany({
    where: { productId: id },
    data: { price: 0 },
  });
  assert.equal((await request(detail)).status, 404);
  assert.equal((await read(search)).total, 0);
  assert.ok(!(await textures()).includes(data.slug));
  assert.ok(
    !(await read("store/categories")).items.some(
      (c: { id: string }) => c.id === data.categoryId,
    ),
  );
});

test("SKU and texture must match the same option", async () => {
  const { variants, ...data } = await listing();
  await db.product.create({
    data: {
      ...data,
      published: true,
      variants: {
        create: [
          ...variants.map((v) => ({ ...v, price: "12" })),
          {
            sku: `another-${data.slug}`,
            price: "10",
            attributes: { Texture: data.slug },
          },
        ],
      },
    },
  });

  const query = `store/products?texture=${data.slug}&q=`;
  assert.equal((await read(`${query}second-${data.slug}`)).total, 0);
  const match = await read(`${query}FIRST-${data.slug}`);
  assert.equal(match.total, 1);
  assert.equal(match.items[0].variants.length, 1);
  assert.equal(match.items[0].variants[0].sku, `first-${data.slug}`);
  assert.equal((await read(`${query}Synthetic`)).items[0].variants.length, 2);
});

test("manager review keeps imported evidence private through explicit publication", async () => {
  const key = randomUUID();
  const common = {
    sourceUrl: `https://example.test/notes/${key}?private=omit#omit`,
    priceConfidence: "Estimate only",
  };
  const product = {
    ...common,
    slug: `piece-${key}`,
    category: `studio-${key}`,
    name: `Observed wig ${key}`,
    attributes: { Length: 18, Texture: "Observed curl", Missing: null },
  };
  await importLeads(
    db,
    [product],
    [{ ...common, slug: `style-${key}`, name: `Observed styling ${key}` }],
  );
  const route = `admin/research-leads?q=${key}&pageSize=1`;
  const sales = await login("sales@example.test");
  assert.equal((await request(route)).status, 401);
  assert.equal((await request(route, sales)).status, 403);
  assert.equal((await request(`${route}&page=0`, manager)).status, 400);
  assert.equal(
    (await request("admin/research-leads?pageSize=101", manager)).status,
    400,
  );
  const first = await read(route, manager);
  const second = await read(`${route}&page=2`, manager);
  assert.equal(first.total, 2);
  assert.equal(first.items.length, 1);
  assert.notEqual(first.items[0].id, second.items[0].id);
  const result = await read(`${route}&kind=PRODUCT`, manager);
  assert.equal(result.total, 1);
  const [lead] = result.items;
  assert.equal(lead.name, product.name);
  assert.equal(lead.priceConfidence, common.priceConfidence);
  assert.equal(lead.source, `https://example.test/notes/${key}`);
  assert.deepEqual(lead.attributes, { Length: 18, Texture: "Observed curl" });
  const service = await read(
    `admin/research-leads?q=STYLING%20${key}`,
    manager,
  );
  assert.equal(service.total, 1);
  assert.equal(service.items[0].kind, "SERVICE");
  assert.equal(service.items[0].product, null);
  const path = `admin/products/${lead.product.id}`;
  const draft = await read(path, sales);
  assert.equal(draft.published, false);
  assert.deepEqual(draft.variants, []);
  assert.equal((await read(`store/products?q=${key}`)).total, 0);
  assert.equal((await request(`store/products/${draft.slug}`)).status, 404);
  const variants = [{ sku: `approved-${key}`, price: "23.45" }];
  const publish = (data: object) =>
    request(path, manager, "PATCH", { published: true, variants, ...data });
  const slug = `studio-${key}`,
    description = "Approved synthetic copy";
  assert.equal((await publish({ slug })).status, 400);
  assert.equal((await publish({ description })).status, 400);
  assert.deepEqual((await read(path, manager)).variants, []);
  assert.equal(
    (await publish({ name: "Studio wig", slug, description })).status,
    200,
  );
  const item = await read(`store/products/${slug}`);
  assert.equal(item.variants[0].price, "23.45");
  assert.equal(item.variants[0].available, 0);
  assert.deepEqual(item.variants[0].attributes, {});
  const list = await read(`store/products?q=approved-${key}`);
  assert.deepEqual(list.items, [item]);
  for (const projection of [
    draft,
    item,
    list,
    await read(`admin/products?q=${key}`, sales),
  ])
    assert.doesNotMatch(
      JSON.stringify(projection),
      /researchLead|observations|sourceUrl|priceConfidence|Observed curl|example\.test|Estimate only/,
    );
  assert.equal(
    (await read(`${route}&kind=PRODUCT`, manager)).items[0].product.published,
    true,
  );
  await db.product.update({
    where: { id: lead.product.id },
    data: { description: draft.description },
  });
  assert.equal((await request(`store/products/${slug}`)).status, 404);
  assert.equal((await read(`store/products?q=approved-${key}`)).total, 0);
});

test("review does not turn malformed observations into links or return raw dossiers", async () => {
  const sourceKey = randomUUID();
  await db.researchLead.create({
    data: {
      sourceKey,
      kind: "SERVICE",
      sourceUrl: "javascript:invalid",
      observations: {
        name: "Example",
        priceConfidence: { internal: "omitted" },
        notes: "omitted",
        attributes: { nested: { notes: "omitted" }, Length: 12 },
      },
    },
  });
  const { items } = await read(`admin/research-leads?q=${sourceKey}`, manager);
  assert.equal(items[0].source, null);
  assert.equal(items[0].priceConfidence, null);
  assert.deepEqual(items[0].attributes, { Length: 12 });
  assert.doesNotMatch(JSON.stringify(items), /javascript:|omitted/);
});

test("the shop catalogue offers the same stock checkout uses whether the pilot location is unset, empty or explicit", async () => {
  const previous = process.env.PILOT_LOCATION_CODE;
  const { variants, ...data } = await listing();
  const product = await db.product.create({
    data: { ...data, published: true, variants: { create: variants[0]! } },
    include: { variants: true },
  });
  const variantId = product.variants[0]!.id;
  const code = `EXAMPLE-${randomUUID()}`;
  const name = "Synthetic explicit stock location";
  const branch = await db.branch.create({
    data: {
      code,
      name,
      organisation: { create: { code, name } },
      locations: { create: { code, name } },
    },
    select: { id: true, locations: { select: { id: true } } },
  });
  const explicit = branch.locations[0]!.id;
  const pilot = await db.location.findUniqueOrThrow({
    where: { code: "NBO-SHOP" },
  });
  await db.$transaction(async (tx) => {
    for (const [locationId, quantityDelta] of [
      [pilot.id, 3],
      [explicit, 2],
    ] as const)
      await postMovement(tx, {
        variantId,
        locationId,
        type: "OPENING",
        quantityDelta,
        reason: "Synthetic pilot location setting",
        referenceId: randomUUID(),
      });
  });
  const created = await request("carts", undefined, "POST", {});
  assert.equal(created.status, 201);
  const cart = (await created.json()) as { id: string; cartToken: string };
  const bag = (body?: unknown) =>
    fetch(`${base}/carts/${cart.id}${body ? "/items" : ""}`, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Cart-Token": cart.cartToken,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  assert.equal((await bag({ variantId, quantity: 1 })).status, 201);
  const offered = async () => {
    const shop = (await read(`store/products/${data.slug}`)).variants[0]
      .available as number;
    const listed = (
      await read(`store/products?q=first-${data.slug}&texture=${data.slug}`)
    ).items[0].variants[0].available as number;
    const response = await bag();
    assert.equal(response.status, 200);
    const checkout = (await response.json()).stock.find(
      (s: { variantId: string }) => s.variantId === variantId,
    ).available as number;
    return { shop, listed, checkout };
  };
  const pilotUnits = { shop: 3, listed: 3, checkout: 3 };
  try {
    delete process.env.PILOT_LOCATION_CODE;
    assert.deepEqual(await offered(), pilotUnits, "unset");
    process.env.PILOT_LOCATION_CODE = "";
    assert.deepEqual(await offered(), pilotUnits, "empty");
    process.env.PILOT_LOCATION_CODE = code;
    assert.deepEqual(
      await offered(),
      { shop: 2, listed: 2, checkout: 2 },
      "explicit",
    );
    await db.location.update({
      where: { id: explicit },
      data: { active: false },
    });
    const shop = await read(`store/products/${data.slug}`);
    assert.equal(shop.variants[0].available, 0, "inactive explicit location");
    assert.equal((await bag()).status, 503);
  } finally {
    if (previous === undefined) delete process.env.PILOT_LOCATION_CODE;
    else process.env.PILOT_LOCATION_CODE = previous;
    await db.branch.update({
      where: { id: branch.id },
      data: {
        active: false,
        locations: { updateMany: { where: {}, data: { active: false } } },
      },
    });
    await db.product.update({
      where: { id: product.id },
      data: { published: false },
    });
  }
});
