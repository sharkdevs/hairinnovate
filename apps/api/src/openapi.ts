import { applyDecorators, RequestMethod } from "@nestjs/common";
import {
  HEADERS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
} from "@nestjs/common/constants";
import {
  ApiBearerAuth,
  ApiBody,
  ApiExtension,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiProperty,
  ApiQuery,
  ApiResponse,
} from "@nestjs/swagger";
import type {
  OpenAPIObject,
  ParameterObject,
  ReferenceObject,
  SchemaObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import type { ApiHeaderOptions } from "@nestjs/swagger";
import { z } from "zod";

export const staffScheme = "bearer";
export const customerScheme = "customer";

/** The JSON body written by the global `ApiErrors` filter for every failed request. */
// Types are explicit because the dev and test runner (tsx) does not emit decorator metadata.
export class ApiErrorBody {
  @ApiProperty({ type: Number, example: 400, description: "HTTP status code." })
  statusCode!: number;
  @ApiProperty({
    type: String,
    example: "Invalid request",
    description:
      "Safe, human-readable reason. Unexpected failures only ever say `Internal server error`.",
  })
  message!: string;
  @ApiProperty({
    type: String,
    format: "uuid",
    description:
      "Matches the `X-Request-ID` response header; quote it when reporting a problem.",
  })
  requestId!: string;
}

const errorText: Record<number, string> = {
  400: "The request is malformed, fails validation or breaks a business rule.",
  401: "The bearer token is missing, malformed, expired or revoked, or the credentials are wrong.",
  403: "The caller is signed in but lacks a permission this operation requires, or the record belongs to another branch.",
  404: "The record does not exist (or is not visible to the caller).",
  409: "The change conflicts with the current state of a record, a concurrent change, or a reused idempotency key.",
  429: "Too many requests; slow down and retry later.",
  500: "Unexpected server error. No internal detail is returned.",
};
const successText: Record<number, string> = {
  200: "Success.",
  201: "Created.",
  204: "Success; the response has no body.",
};

export type ErrorStatus = number | readonly [status: number, text: string];
type Schema = SchemaObject;
type ParamDoc = string | { description: string; schema?: Schema };

export const anyObject: Schema = { type: "object", additionalProperties: true };
export const uuidSchema: Schema = { type: "string", format: "uuid" };
export const timestampSchema: Schema = { type: "string", format: "date-time" };
// Money is always a fixed two-decimal string so no rounding is implied.
export const moneySchema: Schema = { type: "string", example: "1250.00" };

/** Builds an object schema; every property is required unless listed in `optional`. */
export function objectOf(
  properties: Record<string, Schema>,
  optional: readonly string[] = [],
  description?: string,
): Schema {
  return {
    type: "object",
    properties,
    required: Object.keys(properties).filter((k) => !optional.includes(k)),
    ...(description ? { description } : {}),
  };
}
export const listOf = (items: Schema): Schema => ({ type: "array", items });
/** `{ items }` envelope returned by unpaged lists. */
export const itemsOf = (items: Schema, description?: string): Schema =>
  objectOf({ items: listOf(items) }, [], description);
/** Offset-paged envelope returned by most staff registers; `extra` adds endpoint-specific siblings. */
export const pagedOf = (
  items: Schema,
  description?: string,
  extra: Record<string, Schema> = {},
): Schema =>
  objectOf(
    {
      items: listOf(items),
      ...extra,
      total: { type: "integer", minimum: 0 },
      offset: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1 },
      hasMore: { type: "boolean" },
    },
    [],
    description,
  );

/** Converts the validator that parses a payload into its OpenAPI 3.0 schema, so docs cannot drift. */
export const jsonSchema = (schema: z.ZodType): Schema =>
  z.toJSONSchema(schema, {
    io: "input",
    target: "openapi-3.0",
    unrepresentable: "any",
  }) as Schema;

export const idempotencyKey = (
  required = true,
  description = "A fresh UUID per logical command; reuse it only to retry an identical request.",
): ApiHeaderOptions => ({
  name: "Idempotency-Key",
  required,
  schema: { type: "string", format: "uuid" },
  description,
});
export const cartToken: ApiHeaderOptions = {
  name: "X-Cart-Token",
  required: true,
  description:
    "Cart capability returned when the cart was created. Treat it as a secret.",
};
export const orderToken: ApiHeaderOptions = {
  name: "X-Order-Token",
  required: true,
  description:
    "Order capability returned at checkout. Treat it as a secret; it is not a login.",
};
export const serviceToken: ApiHeaderOptions = {
  name: "X-Service-Token",
  required: true,
  description:
    "Job-specific receipt capability returned when the service request was accepted. Treat it as a secret.",
};

export interface EndpointOptions {
  description?: string;
  /** Request body: the zod validator that parses it, or a hand-written schema. */
  body?: z.ZodType | Schema;
  bodyDescription?: string;
  /** Query string: the zod validator that parses it. */
  query?: z.ZodType;
  /** Per-field descriptions for `query`. */
  queryNotes?: Record<string, string>;
  /** Query parameters that no validator describes, such as `@Query("name")` reads. */
  queryParams?: {
    name: string;
    description: string;
    required?: boolean;
    schema?: Schema;
  }[];
  /** Path parameter descriptions, keyed by parameter name. */
  params?: Record<string, ParamDoc>;
  headers?: ApiHeaderOptions[];
  /** Success response body: the shape the handler returns. Omit for 204. */
  response?: z.ZodType | Schema;
  /** Success description; the status code comes from the route itself. */
  ok?: string;
  /** Error statuses this operation can return, with optional specific wording. */
  errors?: ErrorStatus[];
  /** `customer` marks endpoints that take a customer session token rather than a staff one. */
  auth?: "customer";
  /** Names the external sender when the route is a webhook rather than a client-facing call. */
  webhook?: string;
}

const isZod = (value: unknown): value is z.ZodType =>
  value instanceof z.ZodType;
const asSchema = (value: z.ZodType | Schema): Schema =>
  isZod(value) ? jsonSchema(value) : value;
const param = (name: string, doc: ParamDoc) =>
  typeof doc === "string"
    ? ApiParam({ name, description: doc, schema: { type: "string" } })
    : ApiParam({
        name,
        description: doc.description,
        schema: doc.schema ?? { type: "string" },
      });
export const uuidParam = (description: string): ParamDoc => ({
  description,
  schema: uuidSchema,
});

/**
 * Documents one route. List it above the HTTP method decorator: the success status and any
 * `@Header` values are read from what the framework will actually do, so they cannot drift.
 * Staff authentication and permissions come from `@Requires`; this adds everything else.
 */
export function Endpoint(
  summary: string,
  options: EndpointOptions = {},
): MethodDecorator {
  return (target, key, descriptor) => {
    const handler = descriptor.value as object;
    const verb = Reflect.getMetadata(METHOD_METADATA, handler) as
      RequestMethod | undefined;
    if (verb === undefined)
      throw new Error(
        `@Endpoint("${summary}") must be listed above the HTTP method decorator`,
      );
    const status: number =
      Reflect.getMetadata(HTTP_CODE_METADATA, handler) ??
      (verb === RequestMethod.POST ? 201 : 200);
    const fixedHeaders = (Reflect.getMetadata(HEADERS_METADATA, handler) ??
      []) as { name: string; value: string }[];
    const contentType = fixedHeaders
      .find(({ name }) => name.toLowerCase() === "content-type")
      ?.value.split(";")[0];
    const responseHeaders = Object.fromEntries(
      fixedHeaders
        .filter(({ name }) => name.toLowerCase() !== "content-type")
        .map(({ name, value }) => [
          name,
          { description: `Always \`${value}\`.`, schema: { type: "string" } },
        ]),
    );
    const decorators: (MethodDecorator | ClassDecorator)[] = [
      ApiOperation({
        summary,
        description:
          [
            options.webhook
              ? `**Webhook.** Called by ${options.webhook}, not by a browser or staff member. Authenticated by the provider signature, not a bearer token.`
              : undefined,
            options.description,
          ]
            .filter(Boolean)
            .join("\n\n") || undefined,
      }),
      ApiResponse({
        status,
        description: options.ok ?? successText[status] ?? "Success.",
        ...(Object.keys(responseHeaders).length
          ? { headers: responseHeaders }
          : {}),
        ...(status !== 204 && options.response
          ? { schema: asSchema(options.response) }
          : {}),
      }),
    ];
    if (contentType && contentType !== "application/json")
      decorators.push(ApiProduces(contentType));
    if (options.webhook) decorators.push(ApiExtension("x-webhook", true));
    if (options.auth === "customer")
      decorators.push(ApiBearerAuth(customerScheme));
    if (options.body)
      decorators.push(
        ApiBody({
          schema: asSchema(options.body),
          description: options.bodyDescription,
        }),
      );
    if (options.query) {
      const { properties = {}, required = [] } = jsonSchema(options.query);
      for (const [name, schema] of Object.entries(properties))
        decorators.push(
          ApiQuery({
            name,
            required: required.includes(name),
            description: options.queryNotes?.[name],
            schema,
          }),
        );
    }
    for (const q of options.queryParams ?? [])
      decorators.push(
        ApiQuery({
          name: q.name,
          required: q.required ?? false,
          description: q.description,
          schema: q.schema ?? { type: "string" },
        }),
      );
    for (const [name, doc] of Object.entries(options.params ?? {}))
      decorators.push(param(name, doc));
    for (const header of options.headers ?? [])
      decorators.push(ApiHeader(header));
    const errors = new Map<number, string>();
    for (const status of [429, 500]) errors.set(status, errorText[status]!);
    for (const error of options.errors ?? []) {
      const [code, text] = typeof error === "number" ? [error] : error;
      errors.set(code, text ?? errorText[code] ?? "Request failed.");
    }
    for (const [code, description] of errors)
      decorators.push(
        ApiResponse({ status: code, description, type: ApiErrorBody }),
      );
    return applyDecorators(...decorators)(target, key, descriptor);
  };
}

/** Applies the bearer scheme and the 401/403 documentation implied by `@Requires`. */
export function StaffAccess(
  permissions: readonly string[],
): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiBearerAuth(staffScheme),
    ApiExtension("x-required-permissions", [...permissions]),
    ApiResponse({
      status: 401,
      description: errorText[401],
      type: ApiErrorBody,
    }),
    ApiResponse({
      status: 403,
      description: errorText[403],
      type: ApiErrorBody,
    }),
  );
}

export const tagDescriptions: Record<string, string> = {
  Identity:
    "Staff and customer sign-in, the signed-in staff profile, and branch staff accounts.",
  Platform:
    "Health probe plus the staff dashboard, active locations and the audit history.",
  Catalogue:
    "Public catalogue browsing (published, sellable products only) and staff catalogue management.",
  Commerce:
    "Carts, checkout, payments, point of sale, orders, refunds, reports and payment review. Includes the payment-provider webhook.",
  Inventory:
    "Stock balances, movements, adjustments, counts, transfers, goods receipts and reconciliation. Every change is an idempotent ledger command.",
  Procurement:
    "Suppliers and purchase orders for the branch. Costs are only visible with `cost.read`.",
  Services:
    "Public service requests and receipts, plus staff service types, requests and jobs, and the technician workshop queue.",
  Customers:
    "Staff customer records: profiles, orders, jobs, delivery addresses and communication consents.",
  Trade:
    "Trade price lists, accounts and credit policy, plus buyer-facing trade prices.",
  Communications:
    "Staff conversations, notification templates and simulated notices. No live provider is used.",
  WhatsApp:
    "Simulated inbound WhatsApp enquiries for the offline pilot. Disabled outside approved environments.",
};

/**
 * Whenever decorator metadata is emitted (the compiled build, not tsx), Nest also lists a
 * `@Headers("name")` argument typed `string` as a required, undescribed header under the name the
 * handler reads. Header names are case-insensitive, so such an entry is dropped when `@ApiHeader`
 * documents the same header, leaving the documented one with its own casing, schema, description,
 * `required` and position.
 */
export function mergeHeaderParameters(document: OpenAPIObject): OpenAPIObject {
  for (const item of Object.values(document.paths))
    for (const operation of Object.values(item)) {
      if (
        !operation ||
        typeof operation !== "object" ||
        Array.isArray(operation)
      )
        continue;
      const op = operation as {
        parameters?: (ParameterObject | ReferenceObject)[];
      };
      if (!op.parameters) continue;
      const headers = op.parameters.filter(
        (p): p is ParameterObject => !("$ref" in p) && p.in === "header",
      );
      const documented = new Set(
        headers.filter((h) => h.description).map((h) => h.name.toLowerCase()),
      );
      const seen = new Set<string>();
      op.parameters = op.parameters.filter((parameter) => {
        if ("$ref" in parameter || parameter.in !== "header") return true;
        const key = parameter.name.toLowerCase();
        if (seen.has(key) || (documented.has(key) && !parameter.description))
          return false;
        seen.add(key);
        return true;
      });
    }
  return document;
}

/**
 * Finishes the generated document from route metadata: lists each operation's required permissions
 * in its description (from `@Requires`) and collapses security requirements repeated when both the
 * class and the method carry `@Requires`.
 */
export function describePermissions(document: OpenAPIObject): OpenAPIObject {
  for (const item of Object.values(document.paths))
    for (const operation of Object.values(item)) {
      if (
        !operation ||
        typeof operation !== "object" ||
        Array.isArray(operation)
      )
        continue;
      const op = operation as {
        description?: string;
        security?: Record<string, string[]>[];
        "x-required-permissions"?: string[];
      };
      if (op.security)
        op.security = [
          ...new Map(op.security.map((s) => [JSON.stringify(s), s])).values(),
        ];
      const permissions = op["x-required-permissions"];
      if (!permissions) continue;
      const line = permissions.length
        ? `**Staff permissions required:** ${permissions.map((p) => `\`${p}\``).join(", ")}.`
        : "**Any signed-in staff member** may call this.";
      op.description = [op.description, line].filter(Boolean).join("\n\n");
    }
  return document;
}
