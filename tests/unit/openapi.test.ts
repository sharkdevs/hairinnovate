import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { Controller, Headers, Module, Post } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ApiHeader, DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { OpenAPIObject } from "@nestjs/swagger";
import type {
  ParameterObject,
  ReferenceObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { AppModule, createApiDocument } from "../../apps/api/src/application";
import { mergeHeaderParameters } from "../../apps/api/src/openapi";

const verbs = ["get", "put", "post", "delete", "patch"] as const;
type Parameter = {
  name: string;
  in: string;
  description?: string;
  required?: boolean;
  schema?: { format?: string };
};
type Operation = {
  tags?: string[];
  summary?: string;
  security?: unknown[];
  parameters?: Parameter[];
  responses?: Record<
    string,
    { content?: Record<string, { schema?: unknown }> }
  >;
  "x-required-permissions"?: string[];
  "x-webhook"?: boolean;
};
let app: INestApplication;
let document: OpenAPIObject;
before(async () => {
  // Nothing here connects to a database: the document is built from controller metadata alone.
  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix("api/v1");
  document = createApiDocument(app);
});
after(async () => {
  await app?.close();
});

test("receipt order choices require receiving only and never document cost fields", () => {
  const op = document.paths["/api/v1/admin/inventory/receipt-orders"]?.get as
    Operation | undefined;
  assert.ok(op);
  assert.deepEqual(op["x-required-permissions"], ["inventory.receive"]);
  const response = JSON.stringify(op.responses?.[200]);
  assert.match(response, /outstanding/);
  assert.doesNotMatch(response, /unitCost|currency|actor/);
});

test("every API route is tagged, summarised and documented with its responses, parameters and access", () => {
  const routes = Object.entries(document.paths).flatMap(([path, item]) =>
    verbs.flatMap((verb) =>
      item[verb]
        ? [
            {
              id: `${verb.toUpperCase()} ${path}`,
              path,
              op: item[verb] as Operation,
            },
          ]
        : [],
    ),
  );
  assert.ok(routes.length > 100, `only ${routes.length} routes were found`);
  const declared = new Set((document.tags ?? []).map((tag) => tag.name));
  const problems: string[] = [];
  for (const { id, path, op } of routes) {
    if (!op.tags?.length) problems.push(`${id}: no tag`);
    for (const tag of op.tags ?? [])
      if (!declared.has(tag))
        problems.push(`${id}: tag "${tag}" is not described on the document`);
    if (!op.summary?.trim()) problems.push(`${id}: no summary`);
    const statuses = Object.keys(op.responses ?? {});
    if (!statuses.some((status) => status.startsWith("2")))
      problems.push(`${id}: no success response`);
    for (const status of ["429", "500"])
      if (
        !JSON.stringify(op.responses?.[status] ?? {}).includes("ApiErrorBody")
      )
        problems.push(`${id}: ${status} does not use the ApiErrors body`);
    for (const [, name] of path.matchAll(/\{(\w+)\}/g))
      if (
        !op.parameters?.some(
          (p) => p.in === "path" && p.name === name && p.description,
        )
      )
        problems.push(`${id}: path parameter "${name}" has no description`);
    // HTTP header names are case-insensitive, so one header must never appear twice.
    const headers = (op.parameters ?? []).filter((p) => p.in === "header");
    const lowered = headers.map((p) => p.name.toLowerCase());
    for (const name of new Set(
      lowered.filter((n, i) => lowered.indexOf(n) !== i),
    ))
      problems.push(`${id}: header "${name}" is listed more than once`);
    for (const header of headers)
      if (!header.description?.trim())
        problems.push(`${id}: header "${header.name}" has no description`);
    // Anything guarded by @Requires must say so; a public route must not claim a staff login.
    const permissions = op["x-required-permissions"];
    if (permissions && !JSON.stringify(op.security ?? []).includes('"bearer"'))
      problems.push(
        `${id}: requires staff access but declares no bearer security`,
      );
    if (
      permissions &&
      !["401", "403"].every((status) => statuses.includes(status))
    )
      problems.push(`${id}: requires staff access but documents no 401/403`);
    if (!permissions && JSON.stringify(op.security ?? []).includes('"bearer"'))
      problems.push(`${id}: declares staff bearer security without @Requires`);
  }
  assert.deepEqual(problems, []);

  // Every $ref in the document resolves, so the generated UI never shows a broken schema.
  const refs = [
    ...JSON.stringify(document).matchAll(
      /"\$ref":"#\/components\/schemas\/([^"]+)"/g,
    ),
  ];
  for (const [, name] of refs)
    assert.ok(document.components?.schemas?.[name!], `dangling $ref ${name}`);

  assert.ok(document.info.description?.includes("Idempotency"));
  const webhook = routes.find(
    ({ id }) => id === "POST /api/v1/webhooks/payments/{provider}",
  );
  assert.equal(webhook?.op["x-webhook"], true);
});

/** The header parameters of one operation, by name, so a check does not depend on listing order. */
function headerSummary(
  doc: OpenAPIObject,
  path: string,
  verb: (typeof verbs)[number],
) {
  return ((doc.paths[path]?.[verb] as Operation | undefined)?.parameters ?? [])
    .filter((p) => p.in === "header")
    .map(({ name, required, schema }) => ({
      name,
      required,
      format: schema?.format,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

test("each header is documented once, keeping its explicit casing, format and required flag", () => {
  const headers = (path: string, verb: (typeof verbs)[number]) =>
    headerSummary(document, path, verb);
  const key = { name: "Idempotency-Key", required: true, format: "uuid" };
  assert.deepEqual(headers("/api/v1/checkout/account", "post"), [
    key,
    { name: "X-Cart-Token", required: true, format: undefined },
  ]);
  assert.deepEqual(headers("/api/v1/store/account/settings", "patch"), [key]);
  // The cart token is optional on reorder and the key is optional on service intake.
  assert.deepEqual(headers("/api/v1/store/orders/reorder", "post"), [
    key,
    { name: "X-Cart-Token", required: false, format: undefined },
  ]);
  for (const path of [
    "/api/v1/service-requests",
    "/api/v1/admin/service-jobs",
    "/api/v1/admin/service-jobs/{id}/quotes",
  ])
    assert.deepEqual(
      headers(path, "post"),
      [{ name: "Idempotency-Key", required: false, format: "uuid" }],
      path,
    );
  assert.deepEqual(headers("/api/v1/webhooks/payments/{provider}", "post"), [
    { name: "X-Test-Signature", required: true, format: undefined },
  ]);
});

// What the compiled build gives Nest: a `string` header argument is also inferred as a required,
// undescribed, lower-case parameter, while a `string | undefined` one is not. tsx emits no
// decorator metadata, so the fixture states it explicitly instead of altering shared reflection.
const commandKey = {
  name: "Idempotency-Key",
  description: "Command key.",
  required: true,
  schema: { type: "string", format: "uuid" },
};
@Controller("fixture")
class HeaderFixtureController {
  @Post("both")
  @ApiHeader({
    name: "X-Cart-Token",
    description: "Cart secret.",
    required: true,
  })
  @ApiHeader(commandKey)
  @Reflect.metadata("design:paramtypes", [String, String])
  both(
    @Headers("x-cart-token") token: string,
    @Headers("idempotency-key") key: string,
  ) {
    return [token, key];
  }

  @Post("optional")
  @ApiHeader({
    name: "X-Cart-Token",
    description: "Optional cart secret.",
    required: false,
  })
  @ApiHeader(commandKey)
  @Reflect.metadata("design:paramtypes", [Object, String])
  optional(
    @Headers("x-cart-token") token: string | undefined,
    @Headers("idempotency-key") key: string,
  ) {
    return [token, key];
  }
}
@Module({ controllers: [HeaderFixtureController] })
class HeaderFixtureModule {}

test("headers that Nest infers from compiled argument types merge into their documented twin", async () => {
  const fixture = await NestFactory.create(HeaderFixtureModule, {
    logger: false,
  });
  try {
    const raw = SwaggerModule.createDocument(
      fixture,
      new DocumentBuilder().build(),
    );
    const names = (doc: OpenAPIObject, path: string) =>
      headerSummary(doc, path, "post").map(({ name }) => name);
    // Without the merge the document repeats the same header under two casings.
    assert.deepEqual(names(raw, "/fixture/both"), [
      "idempotency-key",
      "Idempotency-Key",
      "x-cart-token",
      "X-Cart-Token",
    ]);
    assert.deepEqual(names(raw, "/fixture/optional"), [
      "idempotency-key",
      "Idempotency-Key",
      "X-Cart-Token",
    ]);

    const merged = createApiDocument(fixture);
    const key = { name: "Idempotency-Key", required: true, format: "uuid" };
    assert.deepEqual(headerSummary(merged, "/fixture/both", "post"), [
      key,
      { name: "X-Cart-Token", required: true, format: undefined },
    ]);
    assert.deepEqual(headerSummary(merged, "/fixture/optional", "post"), [
      key,
      { name: "X-Cart-Token", required: false, format: undefined },
    ]);
  } finally {
    await fixture.close();
  }
});

test("merging headers keeps documented entries, other parameters and references untouched", () => {
  const path: ParameterObject = { name: "id", in: "path", required: true };
  const reference: ReferenceObject = { $ref: "#/components/parameters/Shared" };
  const query: ParameterObject = {
    name: "limit",
    in: "query",
    required: false,
  };
  const implicit: ParameterObject = {
    name: "x-cart-token",
    in: "header",
    required: true,
  };
  const explicit: ParameterObject = {
    name: "X-Cart-Token",
    in: "header",
    required: false,
    description: "Optional.",
  };
  const only: ParameterObject = {
    name: "x-other",
    in: "header",
    required: true,
  };
  const item = mergeHeaderParameters({
    openapi: "3.0.0",
    info: { title: "t", version: "1" },
    paths: {
      "/x/{id}": {
        get: {
          parameters: [path, implicit, reference, explicit, query, only],
          responses: {},
        },
        post: { parameters: [explicit, implicit], responses: {} },
        put: { responses: {} },
      },
    },
  }).paths["/x/{id}"]!;
  assert.deepEqual(item.get?.parameters, [
    path,
    reference,
    explicit,
    query,
    only,
  ]);
  assert.deepEqual(item.post?.parameters, [explicit]);
  assert.equal(item.put?.parameters, undefined);
});
