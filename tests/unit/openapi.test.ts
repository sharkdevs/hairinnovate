import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { OpenAPIObject } from "@nestjs/swagger";
import { AppModule, createApiDocument } from "../../apps/api/src/application";

const verbs = ["get", "put", "post", "delete", "patch"] as const;
type Operation = {
  tags?: string[];
  summary?: string;
  security?: unknown[];
  parameters?: { name: string; in: string; description?: string }[];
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
