import {
  Body,
  Controller,
  Get,
  Headers,
  Header,
  Inject,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { manualChannels } from "@hair/shared";
import type { Request } from "express";
import { Actor, bearer, Public, Requires } from "../auth/access";
import {
  Endpoint,
  idempotencyKey,
  itemsOf,
  jsonSchema,
  listOf,
  moneySchema,
  objectOf,
  pagedOf,
  serviceToken,
  timestampSchema,
  uuidParam,
  uuidSchema,
  type ErrorStatus,
} from "../openapi";
import type { Staff } from "./db-helpers";
import * as input from "./input";
import { JobService } from "./jobs";
import { RelationshipService } from "./relationships";
import { WhatsAppIntakeController } from "./whatsapp-intake.controller";

type Schema = SchemaObject;
const str: Schema = { type: "string" };
const count: Schema = { type: "integer", minimum: 0 };
const flag: Schema = { type: "boolean" };
const nullable = (schema: Schema, description?: string): Schema => ({
  ...schema,
  nullable: true,
  ...(description ? { description } : {}),
});
const amount: Schema = {
  ...moneySchema,
  description: "Decimal amount as a string.",
};
const currencyCode: Schema = { type: "string", example: "KES" };
const phoneNumber: Schema = { type: "string", example: "+254700000000" };
const serviceKind: Schema = {
  type: "string",
  enum: ["SERVICE", "CUSTOM", "CUSTOM_WIG"],
  description: "`CUSTOM` and `CUSTOM_WIG` work must carry a specification.",
};
const jobStatus: Schema = {
  type: "string",
  enum: [
    "RECEIVED",
    "ASSESSMENT",
    "AWAITING_CUSTOMER_APPROVAL",
    "APPROVED",
    "IN_PROGRESS",
    "QUALITY_CHECK",
    "READY_FOR_COLLECTION",
    "COMPLETED",
    "ON_HOLD",
    "CANCELLED",
  ],
};
const orderStatus: Schema = {
  type: "string",
  enum: [
    "PENDING_PAYMENT",
    "CONFIRMED",
    "PROCESSING",
    "READY_FOR_PICKUP",
    "READY_FOR_DISPATCH",
    "SHIPPED",
    "COMPLETED",
    "CANCELLED",
    "REFUNDED",
  ],
};
const contactChannel: Schema = {
  type: "string",
  enum: ["WHATSAPP", "SMS", "EMAIL", "PHOTO"],
};
const consentPurpose: Schema = {
  type: "string",
  enum: ["TRANSACTIONAL", "MARKETING", "INTAKE"],
};
const manualChannel: Schema = {
  type: "string",
  enum: Object.keys(manualChannels),
  description:
    "Where the conversation happens; every channel is handled by hand.",
};
const specification = jsonSchema(input.spec);
const jobNumber: Schema = { type: "string", example: "JOB-0123456789ABCDEF" };
const requestReference: Schema = {
  type: "string",
  example: "REQ-0123456789ABCDEF",
};
const orderNumber: Schema = {
  type: "string",
  example: "HI-0123456789abcdef01234567",
};

const pageNotes = {
  offset: "Records to skip.",
  limit: "Maximum records to return, up to 100.",
};
const jobQueryNotes = {
  ...pageNotes,
  status:
    "Show one stage only, or `OPEN` for every stage except `COMPLETED` and `CANCELLED`.",
  due: "Workload filter for open jobs with a due time: `today` or `overdue` by the Nairobi calendar day. Undated jobs match neither.",
  assigned: "`none` shows only open jobs with no technician assigned.",
};
const jobMissing: ErrorStatus = [404, "No such job in your branch."];
const assignedJobMissing: ErrorStatus = [
  404,
  "No such job in your branch assigned to you.",
];
const customerMissing: ErrorStatus = [404, "No such customer in your branch."];
const conversationMissing: ErrorStatus = [
  404,
  "No such conversation in your branch.",
];
const keyReused: ErrorStatus = [
  409,
  "The Idempotency-Key was already used with different fields.",
];
const jobParam = { id: uuidParam("Service job id.") };
const customerParam = { id: uuidParam("Customer id.") };
const conversationParam = { id: uuidParam("Conversation id.") };

const contactFields: Record<string, Schema> = {
  id: uuidSchema,
  name: str,
  phone: phoneNumber,
  email: nullable(str),
};
const contact = objectOf(contactFields);
const serviceTypeFields: Record<string, Schema> = {
  id: uuidSchema,
  name: str,
  kind: serviceKind,
  indicativePrice: nullable(
    amount,
    "Guide price shown to customers; not a quote.",
  ),
  currency: currencyCode,
};
const serviceType = objectOf(serviceTypeFields);
const staffServiceType = objectOf({ ...serviceTypeFields, active: flag });
const serviceRequest = objectOf({
  id: uuidSchema,
  reference: requestReference,
  branchId: uuidSchema,
  serviceTypeId: uuidSchema,
  name: str,
  phone: phoneNumber,
  description: str,
  specification: nullable(specification),
  status: { type: "string", enum: ["REQUESTED", "RECEIVED"] },
  createdAt: timestampSchema,
  serviceType: objectOf({ name: str, active: flag }),
  job: nullable(
    objectOf({ id: uuidSchema, jobNumber }),
    "The job opened from this request, once it is received.",
  ),
});
const quote = objectOf({
  id: uuidSchema,
  revision: { type: "integer", minimum: 1 },
  scope: str,
  specification: nullable(specification),
  dueAt: nullable(timestampSchema),
  total: amount,
  currency: currencyCode,
  deposit: amount,
  lines: listOf(
    objectOf({
      description: str,
      quantity: { type: "integer", minimum: 1 },
      unitPrice: amount,
      currency: currencyCode,
    }),
  ),
  approval: nullable(
    objectOf({
      decision: { type: "string", enum: ["APPROVED", "DECLINED"] },
      createdAt: timestampSchema,
    }),
    "The customer's decision, once given.",
  ),
});
const jobFields: Record<string, Schema> = {
  id: uuidSchema,
  jobNumber,
  branchId: uuidSchema,
  customerId: uuidSchema,
  serviceTypeId: uuidSchema,
  itemDescription: str,
  instructions: str,
  status: jobStatus,
  priority: { type: "string", enum: ["NORMAL", "HIGH"] },
  dueAt: nullable(timestampSchema),
  assignedTo: nullable(uuidSchema, "The technician the job is assigned to."),
  approvedTotal: nullable(amount, "Set while the current quote is approved."),
  quotedTotal: nullable(amount),
  amountPaid: amount,
  currency: currencyCode,
  createdAt: timestampSchema,
  customer: objectOf({ name: str }),
  assignee: nullable(objectOf({ id: uuidSchema, name: str })),
  serviceType: objectOf({ name: str, kind: serviceKind }),
};
const job = objectOf(jobFields);
const custody = objectOf({
  id: uuidSchema,
  from: str,
  to: str,
  reason: str,
  actorId: uuidSchema,
  createdAt: timestampSchema,
});
const materialFields: Record<string, Schema> = {
  id: uuidSchema,
  jobId: uuidSchema,
  reference: str,
  variantId: uuidSchema,
  locationId: uuidSchema,
  quantity: { type: "integer", minimum: 1 },
  actorId: uuidSchema,
  createdAt: timestampSchema,
};
const material = objectOf(materialFields);
const qualityCheck = objectOf({
  id: uuidSchema,
  jobId: uuidSchema,
  passed: flag,
  notes: str,
  actorId: uuidSchema,
  createdAt: timestampSchema,
});
const appointment = objectOf({
  id: uuidSchema,
  jobId: uuidSchema,
  startsAt: timestampSchema,
  purpose: str,
  createdAt: timestampSchema,
});
const settlement = objectOf({
  id: uuidSchema,
  jobId: uuidSchema,
  amount,
  currency: currencyCode,
  reference: str,
  method: { type: "string", example: "SIMULATED_CASH" },
  actorId: uuidSchema,
  createdAt: timestampSchema,
});
const fixedAmount = (description: string): Schema => ({
  ...moneySchema,
  description,
});
const collectionReceipt = objectOf(
  {
    jobNumber,
    itemDescription: { ...str, description: "The item as recorded at intake." },
    currency: currencyCode,
    quote: objectOf(
      {
        revision: { type: "integer", minimum: 1 },
        scope: str,
        specification: nullable(specification),
        approvedAt: {
          ...timestampSchema,
          description: "When the customer approved this revision.",
        },
        lines: {
          ...listOf(
            objectOf({
              description: str,
              quantity: { type: "integer", minimum: 1 },
              unitPrice: fixedAmount("Price per unit, two decimals."),
              lineTotal: fixedAmount("unitPrice × quantity, two decimals."),
            }),
          ),
          description:
            "Every line of the revision, in a fixed order (by description) so each reprint matches.",
        },
        total: fixedAmount("Approved total, two decimals."),
      },
      [],
      "The approved quote revision the work was done against.",
    ),
    payments: {
      ...listOf(
        objectOf({
          amount: fixedAmount("Settled amount, two decimals."),
          paidAt: timestampSchema,
        }),
      ),
      description:
        "Recorded test settlements, oldest first, up to 100. Empty when the approved total was `0.00`.",
    },
    paymentCount: {
      ...count,
      description:
        "Every recorded settlement, including any beyond `payments`.",
    },
    paid: fixedAmount(
      "Sum of every settlement (not only those listed); equals the approved total.",
    ),
    balance: fixedAmount("Always `0.00`: only settled jobs have a receipt."),
    collectedBy: {
      ...str,
      description: "The collector the item was released to.",
    },
    collectedAt: {
      ...timestampSchema,
      description: "When the handover was recorded.",
    },
  },
  [],
  "Collection receipt of a completed, fully settled job.",
);
const jobDetail = objectOf(
  {
    ...jobFields,
    customer: objectOf({ name: str, phone: phoneNumber }),
    conditionOnIntake: str,
    collectorName: str,
    specification: nullable(specification),
    items: listOf(
      objectOf({
        id: uuidSchema,
        jobId: uuidSchema,
        description: str,
        condition: str,
        accessories: listOf(str),
      }),
    ),
    history: listOf(
      objectOf({
        id: uuidSchema,
        jobId: uuidSchema,
        fromStatus: nullable(jobStatus),
        toStatus: jobStatus,
        reason: str,
        actorId: nullable(uuidSchema, "Empty when the customer acted."),
        createdAt: timestampSchema,
      }),
    ),
    quotes: listOf(quote),
    assignments: listOf(
      objectOf({
        id: uuidSchema,
        jobId: uuidSchema,
        userId: uuidSchema,
        actorId: uuidSchema,
        createdAt: timestampSchema,
      }),
    ),
    materials: listOf(
      objectOf({ ...materialFields, variant: objectOf({ sku: str }) }),
    ),
    qualityChecks: listOf(qualityCheck),
    appointments: listOf(appointment),
    custody: listOf(custody),
    settlements: listOf(settlement),
    handover: nullable(
      objectOf({
        id: uuidSchema,
        jobId: uuidSchema,
        collectorName: str,
        verificationMethod: { type: "string", example: "IN_PERSON" },
        acknowledgement: str,
        actorId: uuidSchema,
        createdAt: timestampSchema,
      }),
      "Set once the item has been released.",
    ),
  },
  [],
  "Each history list is newest first and capped (100 entries; quotes 50).",
);
const technicianJob = objectOf(
  {
    id: uuidSchema,
    jobNumber,
    status: jobStatus,
    priority: { type: "string", enum: ["NORMAL", "HIGH"] },
    dueAt: nullable(timestampSchema),
    itemDescription: str,
    conditionOnIntake: str,
    instructions: str,
    serviceType: objectOf({ name: str, kind: serviceKind }),
    items: listOf(
      objectOf({ description: str, condition: str, accessories: listOf(str) }),
    ),
    quotes: listOf(
      objectOf({
        revision: { type: "integer", minimum: 1 },
        scope: str,
        specification: nullable(specification),
        approval: objectOf({
          decision: { type: "string", enum: ["APPROVED"] },
        }),
      }),
    ),
    materials: listOf(
      objectOf({
        variantId: uuidSchema,
        locationId: uuidSchema,
        quantity: { type: "integer", minimum: 1 },
        reference: str,
        variant: objectOf({ sku: str }),
      }),
    ),
    qualityChecks: listOf(
      objectOf({ passed: flag, notes: str, createdAt: timestampSchema }),
    ),
  },
  [],
  "Workshop view. It has no customer identity, prices or payments. `quotes` holds at most one entry: the current revision, and only while the customer has approved it. Lists are capped (items 30, materials and quality checks 50).",
);
const workload = objectOf(
  {
    date: {
      type: "string",
      format: "date",
      description: "The Nairobi calendar day the counts are for.",
    },
    scope: {
      type: "string",
      enum: ["branch", "assigned"],
      description: "`assigned` counts only the caller's own jobs.",
    },
    dueToday: { ...count, description: "Open jobs due today." },
    overdue: { ...count, description: "Open jobs whose due time has passed." },
    held: { ...count, description: "Open jobs `ON_HOLD`." },
    unassigned: nullable(
      count,
      "Open jobs with no technician. Empty for the `assigned` scope.",
    ),
  },
  [],
  "Counts of open jobs (everything except `COMPLETED` and `CANCELLED`).",
);
const address = objectOf({
  id: uuidSchema,
  customerId: uuidSchema,
  label: str,
  address: str,
  createdAt: timestampSchema,
});
const consent = objectOf({
  id: uuidSchema,
  channel: contactChannel,
  purpose: consentPurpose,
  granted: flag,
  createdAt: timestampSchema,
});
const tradeList = objectOf({
  id: uuidSchema,
  priceListId: uuidSchema,
  minimumUnits: { type: "integer", minimum: 1 },
  active: flag,
  priceList: objectOf({ name: str, currency: currencyCode }),
});
const tradeAccountFields: Record<string, Schema> = {
  id: uuidSchema,
  customerId: uuidSchema,
  businessName: str,
  status: { type: "string", enum: ["PENDING", "APPROVED", "SUSPENDED"] },
  priceListId: uuidSchema,
  approvedAt: nullable(timestampSchema),
  createdAt: timestampSchema,
};
const tradePrice = objectOf({
  unitPrice: amount,
  currency: currencyCode,
});
const assignment = objectOf({
  id: uuidSchema,
  userId: uuidSchema,
  actorId: uuidSchema,
  createdAt: timestampSchema,
});
const message = objectOf({
  id: uuidSchema,
  conversationId: uuidSchema,
  text: str,
  kind: { type: "string", example: "MANUAL_NOTE" },
  actorId: uuidSchema,
  createdAt: timestampSchema,
});
const touchpointFields: Record<string, Schema> = {
  id: uuidSchema,
  customerId: uuidSchema,
  conversationId: uuidSchema,
  orderId: uuidSchema,
  source: { type: "string", example: "whatsapp" },
  medium: { type: "string", example: "staff-assisted" },
  campaign: nullable(str),
  actorId: uuidSchema,
  createdAt: timestampSchema,
};
const touchpoint = objectOf(touchpointFields);
const staffMember = itemsOf(objectOf({ id: uuidSchema, name: str }));
const openConversation = (() => {
  const schema = jsonSchema(input.openConversation);
  return {
    ...schema,
    properties: { ...schema.properties, channel: manualChannel },
  };
})();

@ApiTags("Services")
@Controller()
class PublicServiceController {
  constructor(@Inject(JobService) private readonly jobs: JobService) {}
  @Endpoint("List bookable service types and branches", {
    description:
      "The active service types (up to 200) and active branches (up to 200), by name. Use them to fill in the public service request form.",
    response: objectOf({
      items: listOf(serviceType),
      branches: listOf(objectOf({ id: uuidSchema, name: str })),
    }),
  })
  @Public()
  @Get("service-types")
  types() {
    return this.jobs.types();
  }
  @Endpoint("Submit a service request", {
    description:
      "Records a customer's request for a branch to review. Nothing is booked yet: staff receive the item at the branch and open a job. Keep the returned `reference` to quote when contacting the branch. `CUSTOM` and `CUSTOM_WIG` service types need a non-empty `specification`.",
    body: input.serviceRequest,
    bodyDescription:
      "`phone` accepts local (`0700 000 000`) or international form and is stored as `+254…`.",
    headers: [
      idempotencyKey(
        false,
        "Optional UUID. Retrying with the same key and identical fields returns the original request instead of creating a second one.",
      ),
    ],
    response: objectOf({
      id: uuidSchema,
      reference: requestReference,
      status: { type: "string", enum: ["REQUESTED"] },
    }),
    ok: "The request was recorded (or the original one is returned for a repeated key).",
    errors: [
      [
        400,
        "The fields are invalid, the Idempotency-Key is not a UUID, or a custom service has no specification.",
      ],
      [404, "The service type or branch does not exist or is not active."],
      keyReused,
    ],
  })
  @Public()
  @Post("service-requests")
  request(@Body() body: unknown, @Headers("idempotency-key") key?: string) {
    return this.jobs.request(body, key);
  }

  // These two routes bypass staff authentication only; each requires the job-specific receipt capability.
  @Endpoint("Show a service job receipt", {
    description:
      "The customer's own view of one job: status, due date, totals and every quote revision. It needs the private `X-Service-Token` that staff issued once when the item was accepted. An unknown job, a wrong token and a malformed token all answer the same 404, so job numbers cannot be probed.",
    params: {
      id: "The job number from the receipt (`JOB-` plus 16 hex digits), or the job UUID.",
    },
    headers: [serviceToken],
    response: objectOf({
      id: uuidSchema,
      jobNumber,
      status: jobStatus,
      itemDescription: str,
      dueAt: nullable(timestampSchema),
      currency: currencyCode,
      amountPaid: amount,
      quotedTotal: nullable(amount),
      approvedTotal: nullable(amount),
      quotes: listOf(quote),
    }),
    ok: "The receipt view of the job. Quotes are newest revision first (up to 50).",
    errors: [
      [400, "The job reference is neither a job number nor a UUID."],
      [404, "The job is unknown or the token does not belong to it."],
    ],
  })
  @Public()
  @Header("Cache-Control", "private, no-store")
  @Get("service-jobs/:id")
  detail(
    @Param("id") jobId: string,
    @Headers("x-service-token") token?: string,
  ) {
    return this.jobs.privateJob(jobId, token);
  }
  @Endpoint("Approve or decline a service quote", {
    description:
      "The customer answers the job's current quote revision using the receipt capability. Approving moves the job to `APPROVED` and fixes the approved total and specification; declining returns it to `ASSESSMENT` so staff can issue a new revision. Repeating the same decision is harmless.",
    params: {
      id: "The job number from the receipt (`JOB-` plus 16 hex digits), or the job UUID.",
    },
    body: input.decision,
    bodyDescription: "`quoteId` must be the job's newest quote revision.",
    headers: [serviceToken],
    response: objectOf({
      quoteId: uuidSchema,
      decision: { type: "string", enum: ["APPROVED", "DECLINED"] },
    }),
    ok: "The decision was recorded, or the same decision had already been recorded.",
    errors: [
      [400, "The decision is invalid or the job reference is malformed."],
      [404, "The job is unknown or the token does not belong to it."],
      [
        409,
        "The quote is not the current revision, or it was already decided the other way or is no longer awaiting a decision.",
      ],
    ],
  })
  @Public()
  @Header("Cache-Control", "private, no-store")
  @Post("service-jobs/:id/approvals")
  approve(
    @Param("id") jobId: string,
    @Body() body: unknown,
    @Headers("x-service-token") token?: string,
  ) {
    return this.jobs.approve(jobId, token, body);
  }
}

@ApiTags("Services")
@Requires("services.manage")
@Controller("admin")
class JobController {
  constructor(@Inject(JobService) private readonly jobs: JobService) {}
  @Endpoint("List all service types", {
    description:
      "Every service type, active or not, active ones first and then by name. Service types are shared by all branches. Without filters the whole list is paged as before. Retiring, reactivating or renaming can move a service to another page: `id` returns that exact record wherever it now falls, and `q` finds services by part of their name (matches are paged in the same order, so a common word can still leave a match on a later page).",
    query: input.savedSearch,
    queryNotes: {
      ...pageNotes,
      q: "Optional. Part of the service name, case-insensitive (up to 80 characters).",
      id: "Optional. One service type's id: only that record is listed (an empty page when there is none), whatever its name or position. Combined with `q`, both must match.",
    },
    response: pagedOf(staffServiceType),
    errors: [400],
  })
  @Get("service-types")
  allTypes(@Query() q: unknown) {
    return this.jobs.allTypes(q);
  }
  @Endpoint("Create a service type", {
    description:
      "Adds a service customers can request. Names are unique. Setting `indicativePrice` also needs the `prices.edit` permission.",
    body: input.newType,
    response: serviceType,
    ok: "The service type was created (active).",
    errors: [
      400,
      [403, "`indicativePrice` was set without the `prices.edit` permission."],
      [409, "A service type with this name already exists."],
    ],
  })
  @Post("service-types")
  type(@Actor() a: Staff, @Body() b: unknown) {
    return this.jobs.newType(a, b);
  }
  @Endpoint("Edit a service type", {
    description:
      "Renames a service type, switches it on or off, or changes its indicative price (`null` clears it). At least one field is required. Deactivating a type hides it from the public form but keeps existing jobs. Changing `indicativePrice` also needs the `prices.edit` permission.",
    params: { id: uuidParam("Service type id.") },
    body: input.editType,
    response: staffServiceType,
    ok: "The service type after the change.",
    errors: [
      400,
      [
        403,
        "`indicativePrice` was changed without the `prices.edit` permission.",
      ],
      [404, "No such service type."],
      [409, "Another service type already has this name."],
    ],
  })
  @Patch("service-types/:id")
  editType(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.editType(a, k, b);
  }
  @Endpoint("List service requests", {
    description:
      "Public service requests addressed to the caller's branch, newest first. A request stays `REQUESTED` until staff receive the item (`RECEIVED`).",
    query: input.requestQueue,
    queryNotes: {
      ...pageNotes,
      q: "Part of the request reference (`REQ-…`), or of the requester's name or phone number.",
      status: "Show only requests in this state.",
    },
    response: pagedOf(serviceRequest),
    errors: [400],
  })
  @Get("service-requests")
  requests(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.requests(a, q);
  }
  @Endpoint("Show a service request", {
    description: "One public service request addressed to the caller's branch.",
    params: { id: uuidParam("Service request id.") },
    response: serviceRequest,
    errors: [400, [404, "No such service request in your branch."]],
  })
  @Get("service-requests/:id")
  requestDetail(@Actor() a: Staff, @Param("id") k: string) {
    return this.jobs.requestDetail(a, k);
  }
  @Endpoint("List technicians who can be assigned jobs", {
    description:
      "Active staff in the caller's branch who hold `services.work`, by name. Use it to pick the assignee for a job.",
    query: input.pagination,
    queryNotes: pageNotes,
    response: staffMember,
    errors: [400],
  })
  @Get("service-assignees")
  assignees(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.assignees(a, q);
  }
  @Endpoint("Accept an item and open a service job", {
    description:
      "Receives a customer's item at the counter and opens a job in the caller's branch. Provide either a public service request (`requestId` with the `verifiedPhone` that was checked in person; the request must still be `REQUESTED`) or a walk-in (`customerId` plus `serviceTypeId`). The response carries `accessToken`, the private receipt capability the customer needs to view and approve quotes. It is shown **only once**; hand it over and never store it. Custody starts with the receiving staff member.",
    body: input.intake,
    bodyDescription:
      "Request path: `requestId` and `verifiedPhone`, without `customerId` or `serviceTypeId`. Walk-in path: `customerId` and `serviceTypeId`, without `verifiedPhone`. `CUSTOM` and `CUSTOM_WIG` service types need a `specification`, either here or on the request.",
    headers: [
      idempotencyKey(
        false,
        "Optional UUID, scoped to your branch and account. Retrying the same form with the same key returns the job already opened (marked `repeated`, without the access token) instead of a second job.",
      ),
    ],
    response: objectOf(
      {
        ...jobFields,
        accessToken: {
          ...str,
          description:
            "Private receipt capability, 43 characters. Present on the first response only.",
        },
        repeated: {
          type: "boolean",
          enum: [true],
          description:
            "Present instead of `accessToken` when an Idempotency-Key retry returned the existing job.",
        },
      },
      ["accessToken", "repeated"],
    ),
    ok: "The job was opened (or the existing job is returned for a repeated Idempotency-Key).",
    errors: [
      [
        400,
        "The fields are invalid, the Idempotency-Key is not a UUID, or a custom service has no specification.",
      ],
      [
        404,
        "The customer is not in your branch, or the service type is unknown or inactive.",
      ],
      [
        409,
        "The request was already received or belongs to another branch, the verified phone does not match it, or the Idempotency-Key was used with different fields.",
      ],
    ],
  })
  @Header("Cache-Control", "private, no-store")
  @Post("service-jobs")
  intake(
    @Actor() a: Staff,
    @Body() b: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.jobs.intake(a, b, key);
  }
  @Endpoint("List service jobs", {
    description:
      "Jobs in the caller's branch, newest first, with the customer name and assignee.",
    query: input.jobQueue,
    queryNotes: {
      ...jobQueryNotes,
      q: "Part of the job number, item description, or the customer's name or phone number.",
    },
    response: pagedOf(job),
    errors: [400],
  })
  @Get("service-jobs")
  list(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.list(a, q);
  }
  @Endpoint("Count open jobs for the branch", {
    description:
      "How many open jobs in the caller's branch are due today, overdue, on hold, or unassigned. Closed jobs (`COMPLETED`, `CANCELLED`) are never counted.",
    response: workload,
  })
  @Get("service-jobs/workload")
  workload(@Actor() a: Staff) {
    return this.jobs.workload(a);
  }
  @Endpoint("Show a service job", {
    description:
      "The full job record: customer, quotes, history, assignments, materials, quality checks, appointments, custody trail, settlements and handover.",
    params: jobParam,
    response: jobDetail,
    errors: [400, jobMissing],
  })
  @Get("service-jobs/:id")
  detail(@Actor() a: Staff, @Param("id") k: string) {
    return this.jobs.detail(a, k);
  }
  @Endpoint("Show a job's collection receipt", {
    description:
      "The printable record of a completed collection: the approved quote revision with its lines, the recorded test settlements (oldest first, up to 100) and when, and to whom, the item was handed over. It is available only once the job is `COMPLETED` through a verified handover and its approved total is fully settled (a `0.00` total needs no settlement). Every field is an issued fact that no longer changes, so a reprint is identical; the current service type name, which staff can rename, is deliberately left out. It creates no sale, payment or approval. The private receipt code, verification method, collector acknowledgement, payment references, contact details and internal ids are never included.",
    params: jobParam,
    response: collectionReceipt,
    ok: "The collection receipt.",
    errors: [
      400,
      jobMissing,
      [
        409,
        "The job is not completed through a handover, or its approved total is not fully settled.",
      ],
    ],
  })
  @Header("Cache-Control", "private, no-store")
  @Get("service-jobs/:id/collection-receipt")
  collectionReceipt(@Actor() a: Staff, @Param("id") k: string) {
    return this.jobs.collectionReceipt(a, k);
  }
  @Endpoint("Change a job's stage", {
    description:
      "Moves a job to another stage. Allowed manual moves: `RECEIVED`→`ASSESSMENT`, `APPROVED`→`IN_PROGRESS`, `IN_PROGRESS`→`QUALITY_CHECK`, `ON_HOLD` back to the stage it was held from, and any open job to `ON_HOLD` or `CANCELLED` (both need a `reason`). Starting work needs an assignee, a current approved quote and any agreed deposit paid. Cancelling is refused once money has been taken or materials used. `COMPLETED` is reached only through a handover, `AWAITING_CUSTOMER_APPROVAL` only by issuing a quote.",
    params: jobParam,
    body: input.statusChange,
    response: job,
    ok: "The job after the stage change.",
    errors: [
      [
        400,
        "The status or reason is invalid, or a reason is missing for `ON_HOLD`/`CANCELLED`.",
      ],
      jobMissing,
      [
        409,
        "The move is not allowed from the current stage, work cannot start yet, or the job has payments or materials and cannot be cancelled.",
      ],
    ],
  })
  @Patch("service-jobs/:id/status")
  status(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.change(a, k, b);
  }
  @Endpoint("Issue a quote revision", {
    description:
      "Prices the job as a new numbered revision (lines × quantity, with an optional deposit) and moves it to `AWAITING_CUSTOMER_APPROVAL`, clearing any earlier approval. The customer then approves or declines it with their receipt token. The job must already be assessed. A revision keeps the previous specification fields it does not name. Send `basedOnRevision` to be told if someone else issued a newer revision meanwhile.",
    params: jobParam,
    body: input.quote,
    headers: [
      idempotencyKey(
        false,
        "Optional UUID, scoped to this job and your account. Retrying with the same key returns the revision already issued instead of a new one.",
      ),
    ],
    response: quote,
    ok: "The quote revision was issued (or the existing revision is returned for a repeated Idempotency-Key).",
    errors: [
      [
        400,
        "The fields are invalid, the total is below what is already paid or below the deposit, the currency differs from the job, or a custom job has no specification.",
      ],
      jobMissing,
      [
        409,
        "The job has not been assessed yet (or is on hold or closed), a newer revision exists, or the Idempotency-Key was used with different fields.",
      ],
    ],
  })
  @Post("service-jobs/:id/quotes")
  quote(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.jobs.quote(a, k, b, key);
  }
  @Endpoint("Assign a technician to a job", {
    description:
      "Sets the technician who works the job, who then sees it under `/admin/work/jobs`. The technician must be an active member of the job's branch with `services.work`. Assigning the current assignee again changes nothing.",
    params: jobParam,
    body: input.assignment,
    response: objectOf({ jobId: uuidSchema, userId: uuidSchema }),
    ok: "The technician is assigned.",
    errors: [
      400,
      [
        404,
        "No such job in your branch, or the user is not an active technician of the branch.",
      ],
      [409, "The job is closed."],
    ],
  })
  @Post("service-jobs/:id/assignments")
  assign(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.assign(a, k, b);
  }
  @Endpoint("Record materials used on a job", {
    description:
      "Issues stock from a branch location to a job in progress and deducts it from inventory. `reference` is unique per job: repeating it with identical values returns the earlier record without deducting twice.",
    params: jobParam,
    body: input.material,
    response: material,
    ok: "The material use was recorded (or the earlier record is returned for a repeated reference).",
    errors: [
      400,
      [
        404,
        "No such job in your branch, or the stock location is not an active location of your branch.",
      ],
      [
        409,
        "The job is not `IN_PROGRESS`, the reference was used with different values, or there is not enough stock.",
      ],
    ],
  })
  @Post("service-jobs/:id/materials")
  material(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.material(a, k, b);
  }
  @Endpoint("Record a quality check", {
    description:
      "Records the outcome for a job in `QUALITY_CHECK`. A pass moves it to `READY_FOR_COLLECTION`; a fail sends it back to `IN_PROGRESS` for rework.",
    params: jobParam,
    body: input.qc,
    response: job,
    ok: "The job after the check.",
    errors: [
      400,
      jobMissing,
      [409, "The job is not awaiting a quality check."],
    ],
  })
  @Post("service-jobs/:id/quality-checks")
  quality(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.quality(a, k, b);
  }
  @Endpoint("Record a simulated cash settlement", {
    description:
      "Records a payment against the approved total, for local and test environments only. It is refused everywhere else. Real payments are not taken through this route. `reference` is unique per job: repeating it with the same amount returns the earlier settlement.",
    params: jobParam,
    body: input.settlement,
    response: settlement,
    ok: "The settlement was recorded (or the earlier one is returned for a repeated reference).",
    errors: [
      400,
      [
        403,
        "Simulated settlement is not available outside a local or test environment.",
      ],
      jobMissing,
      [
        409,
        "The job has no approved total or is closed, the amount would exceed the approved balance, or the reference was used with different values.",
      ],
    ],
  })
  @Post("service-jobs/:id/settlements")
  settle(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.settlement(a, k, b);
  }
  @Endpoint("Transfer custody of the item", {
    description:
      "Records the item moving between members of branch staff. `from` must be the current holder (the last custody event's `to`) and `to` an active staff member's id. Releasing the item to the customer is done with a handover instead.",
    params: jobParam,
    body: input.custody,
    response: custody,
    ok: "The custody transfer was recorded.",
    errors: [
      [400, "The fields are invalid, or `to` is not a staff id."],
      [
        404,
        "No such job in your branch, or `to` is not an active staff member of the branch.",
      ],
      [
        409,
        "The job is closed, `from` is not the current holder, or the holder is unchanged.",
      ],
    ],
  })
  @Post("service-jobs/:id/custody")
  custody(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.transfer(a, k, b);
  }
  @Endpoint("Schedule an appointment for a job", {
    description:
      "Adds an appointment with a start time and purpose to an open job.",
    params: jobParam,
    body: input.appointment,
    response: appointment,
    ok: "The appointment was added.",
    errors: [400, jobMissing, [409, "The job is closed."]],
  })
  @Post("service-jobs/:id/appointments")
  appointment(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.addAppointment(a, k, b);
  }
  @Endpoint("Hand the item back to the customer", {
    description:
      "Releases the finished item after the customer shows their receipt token and the collector is verified in person. The job must be `READY_FOR_COLLECTION` and paid in full; a cancelled job with nothing paid can also be returned. The job becomes `COMPLETED` (or stays `CANCELLED`), and custody returns to the customer. An item can be released once.",
    params: jobParam,
    body: input.handover,
    bodyDescription:
      "`receiptToken` is the private access token issued at intake and must match this job. It is a secret: do not log it. `collectorName` must match the collector named at intake (case-insensitively).",
    response: job,
    ok: "The item was released; the job is returned in its final stage.",
    errors: [
      400,
      [404, "No such job in your branch, or the receipt token does not match."],
      [
        409,
        "The job is not ready and fully paid, the collector is not the authorised one, or the item was already released.",
      ],
    ],
  })
  @Post("service-jobs/:id/handovers")
  handover(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.handover(a, k, b);
  }
}

@ApiTags("Services")
@Requires("services.work")
@Controller("admin/work/jobs")
class WorkController {
  constructor(@Inject(JobService) private readonly jobs: JobService) {}
  @Endpoint("List my assigned jobs", {
    description:
      "The technician's workshop queue: only jobs in the caller's branch that are assigned to the caller, newest first. The view has no customer identity, prices or payments. `q` matches the job number and item description only, and `assigned=none` is always empty here.",
    query: input.jobQueue,
    queryNotes: {
      ...jobQueryNotes,
      q: "Part of the job number or item description.",
    },
    response: pagedOf(technicianJob),
    errors: [400],
  })
  @Get()
  list(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.list(a, q, true);
  }
  @Endpoint("Count my open jobs", {
    description:
      "How many of the caller's own open jobs are due today, overdue or on hold. `unassigned` is always empty for this scope.",
    response: workload,
  })
  @Get("workload")
  workload(@Actor() a: Staff) {
    return this.jobs.workload(a, true);
  }
  @Endpoint("Show an assigned job", {
    description:
      "The workshop view of one job assigned to the caller: item, condition, instructions, the approved specification, materials used and quality checks. It never shows the customer or any money.",
    params: jobParam,
    response: technicianJob,
    errors: [400, assignedJobMissing],
  })
  @Get(":id")
  detail(@Actor() a: Staff, @Param("id") k: string) {
    return this.jobs.detail(a, k, true);
  }
  @Endpoint("List materials available for a job", {
    description:
      "Variants with free stock at active locations of the caller's branch, ordered by SKU, that can be recorded against the assigned job. Stock counts are not shown.",
    params: jobParam,
    query: input.pagination,
    queryNotes: pageNotes,
    response: itemsOf(
      objectOf({
        variantId: uuidSchema,
        sku: str,
        locationId: uuidSchema,
        name: { ...str, description: "The stock location's name." },
      }),
    ),
    errors: [400, assignedJobMissing],
  })
  @Get(":id/material-options")
  options(@Actor() a: Staff, @Param("id") k: string, @Query() q: unknown) {
    return this.jobs.materialOptions(a, k, q);
  }
  @Endpoint("Move an assigned job along the workshop", {
    description:
      "Technicians may only start work (`IN_PROGRESS`) or send it for checking (`QUALITY_CHECK`); other stages are managed by service managers. Starting needs a current approved quote and any agreed deposit paid.",
    params: jobParam,
    body: input.statusChange,
    response: technicianJob,
    ok: "The job after the stage change.",
    errors: [
      400,
      [
        403,
        "The caller lacks `services.work`, or asked for a stage other than `IN_PROGRESS` or `QUALITY_CHECK`.",
      ],
      assignedJobMissing,
      [
        409,
        "The move is not allowed from the current stage, or work cannot start yet.",
      ],
    ],
  })
  @Patch(":id/status")
  status(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.change(a, k, b, true);
  }
  @Endpoint("Record materials used on an assigned job", {
    description:
      "Issues stock from a branch location to the job and deducts it from inventory. `reference` is unique per job: repeating it with identical values changes nothing and returns the job again.",
    params: jobParam,
    body: input.material,
    response: technicianJob,
    ok: "The job with the material use recorded.",
    errors: [
      400,
      [
        404,
        "No such job in your branch assigned to you, or the stock location is not an active location of your branch.",
      ],
      [
        409,
        "The job is not `IN_PROGRESS`, the reference was used with different values, or there is not enough stock.",
      ],
    ],
  })
  @Post(":id/materials")
  material(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.material(a, k, b, true);
  }
  @Endpoint("Record a quality check on an assigned job", {
    description:
      "Records the outcome for a job in `QUALITY_CHECK`. A pass moves it to `READY_FOR_COLLECTION`; a fail sends it back to `IN_PROGRESS`.",
    params: jobParam,
    body: input.qc,
    response: technicianJob,
    ok: "The job after the check.",
    errors: [
      400,
      assignedJobMissing,
      [409, "The job is not awaiting a quality check."],
    ],
  })
  @Post(":id/quality-checks")
  quality(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.jobs.quality(a, k, b, true);
  }
}

@ApiTags("Customers")
@Requires("customers.manage")
@Controller("admin/customers")
class CustomerController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Endpoint("List customers", {
    description:
      "Customers linked to the caller's branch, by name. Customers of other branches are not visible.",
    query: input.customerSearch,
    queryNotes: {
      ...pageNotes,
      q: "Part of the customer's name or phone number.",
    },
    response: pagedOf(contact),
    errors: [400],
  })
  @Get()
  list(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.customers(a, q);
  }
  @Endpoint("Create a customer", {
    description:
      "Adds a contact to the caller's branch, or returns the existing record when the phone number is already a contact of this branch (the submitted name and email are not applied to it). A phone number that belongs to a contact of another branch is refused: verify the person in person and link them instead.",
    body: input.contact,
    bodyDescription:
      "`phone` accepts local (`0700 000 000`) or international form and is stored as `+254…`.",
    response: contact,
    ok: "The customer record linked to your branch.",
    errors: [
      400,
      [
        409,
        "This phone number is already a contact of another branch. Verify them in person and use `POST /admin/customers/link`.",
      ],
    ],
  })
  @Post()
  create(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.customer(a, b);
  }
  @Endpoint("Link an existing customer to this branch", {
    description:
      "Attaches a customer who already exists elsewhere to the caller's branch after verifying them in person. The evidence is written to the audit trail. Returns the stored record; the submitted name and email are not applied to an existing contact.",
    body: input.linkContact,
    bodyDescription:
      "`evidence` records how the person was verified at the counter and is kept in the audit trail.",
    response: contact,
    ok: "The customer record linked to your branch.",
    errors: [400],
  })
  @Post("link")
  link(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.linkContact(a, b);
  }
  @Endpoint("Show a customer profile", {
    description:
      "The contact with their saved addresses (30 newest), consent history (100 newest) and the most recent 50 service jobs and 50 orders in the caller's branch. Use the order and job lists for older records.",
    params: customerParam,
    response: objectOf({
      ...contactFields,
      addresses: listOf(address),
      consents: listOf(
        objectOf({
          channel: contactChannel,
          purpose: consentPurpose,
          granted: flag,
          createdAt: timestampSchema,
        }),
      ),
      jobs: listOf(objectOf({ id: uuidSchema, jobNumber, status: jobStatus })),
      orders: listOf(
        objectOf({ id: uuidSchema, orderNumber, status: orderStatus }),
      ),
    }),
    errors: [400, customerMissing],
  })
  @Get(":id")
  profile(@Actor() a: Staff, @Param("id") k: string) {
    return this.crm.profile(a, k);
  }
  @Endpoint("List a customer's orders", {
    description: "The customer's orders in the caller's branch, newest first.",
    params: customerParam,
    query: input.recordSearch,
    queryNotes: { ...pageNotes, q: "Part of the order number." },
    response: pagedOf(
      objectOf({
        id: uuidSchema,
        orderNumber,
        status: orderStatus,
        createdAt: timestampSchema,
      }),
    ),
    errors: [400, customerMissing],
  })
  @Get(":id/orders")
  orders(@Actor() a: Staff, @Param("id") k: string, @Query() q: unknown) {
    return this.crm.customerOrders(a, k, q);
  }
  @Endpoint("List a customer's service jobs", {
    description:
      "The customer's service jobs in the caller's branch, newest first.",
    params: customerParam,
    query: input.recordSearch,
    queryNotes: { ...pageNotes, q: "Part of the job number." },
    response: pagedOf(
      objectOf({
        id: uuidSchema,
        jobNumber,
        status: jobStatus,
        createdAt: timestampSchema,
      }),
    ),
    errors: [400, customerMissing],
  })
  @Get(":id/jobs")
  jobs(@Actor() a: Staff, @Param("id") k: string, @Query() q: unknown) {
    return this.crm.customerJobs(a, k, q);
  }
  @Endpoint("Add a customer address", {
    description: "Saves a labelled address for the customer.",
    params: customerParam,
    body: input.address,
    response: address,
    ok: "The address was saved.",
    errors: [400, customerMissing],
  })
  @Post(":id/addresses")
  address(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.crm.address(a, k, b);
  }
  @Endpoint("Record a customer's consent decision", {
    description:
      "Appends a consent decision for one channel and purpose. History is never edited: record a new decision with `granted: false` to withdraw consent. Messages are only simulated for customers whose latest decision grants the channel and purpose.",
    params: customerParam,
    body: input.consent,
    bodyDescription:
      "`evidence` states how consent was given, for example `Verbal consent at the counter`. The `PHOTO` channel pairs only with the `INTAKE` purpose, and `INTAKE` only with `PHOTO`.",
    response: consent,
    ok: "The consent decision was recorded.",
    errors: [400, customerMissing],
  })
  @Post(":id/consents")
  consent(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.crm.consent(a, k, b);
  }
}

@ApiTags("Trade")
@Requires("trade.manage")
@Controller("admin/trade")
class TradeController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Endpoint("List the branch's trade price lists", {
    description:
      "Active trade price lists assigned to the caller's branch, with the minimum units a buyer must order, by list name. Use a list's `id` (not `priceListId`) when opening a trade account.",
    query: input.savedSearch,
    queryNotes: {
      ...pageNotes,
      q: "Part of the price list name.",
      id: "Exact trade price list `id`, for example one just activated. Other filters still apply.",
    },
    response: pagedOf(tradeList),
    errors: [400],
  })
  @Get("price-lists")
  lists(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.lists(a, q);
  }
  @Endpoint("List base price lists", {
    description:
      "Active KES price lists that the caller's branch can assign for trade, with up to 100 priced variants each. These are the lists to pass as `priceListId` to `POST /admin/trade/price-lists`. Lists already assigned to another branch are not shown.",
    query: input.savedSearch,
    queryNotes: {
      ...pageNotes,
      q: "Part of the price list name.",
      id: "Exact base list `id`, for example one just created. It is returned only if the branch can assign it.",
    },
    response: pagedOf(
      objectOf({
        id: uuidSchema,
        name: str,
        currency: currencyCode,
        items: listOf(
          objectOf({
            variantId: uuidSchema,
            price: amount,
            minimumQuantity: { type: "integer", minimum: 1 },
            currency: currencyCode,
            variant: objectOf({
              sku: str,
              product: objectOf({ name: str }),
            }),
          }),
        ),
      }),
    ),
    errors: [400],
  })
  @Get("base-price-lists")
  baseLists(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.baseLists(a, q);
  }
  @Endpoint("Create a base price list", {
    description:
      "Creates a KES price list of up to 100 positive unit prices, one per variant, and attaches it to the caller's branch as an **inactive** trade list with a minimum of 1 unit. Activate it with `POST /admin/trade/price-lists`. Needs both `trade.manage` and `prices.edit`.",
    body: input.basePriceList,
    response: objectOf({
      id: uuidSchema,
      name: str,
      currency: currencyCode,
      items: listOf(
        objectOf({
          variantId: uuidSchema,
          price: amount,
          minimumQuantity: { type: "integer", minimum: 1 },
          currency: currencyCode,
        }),
      ),
    }),
    ok: "The base price list was created.",
    errors: [
      [
        400,
        "The fields are invalid, a variant appears twice, or a price is not positive.",
      ],
      [
        404,
        "A variant does not exist, is inactive or archived, or is not priced in KES.",
      ],
      [409, "A price list with this name already exists."],
    ],
  })
  @Requires("trade.manage", "prices.edit")
  @Post("base-price-lists")
  createBase(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.createBaseList(a, b);
  }
  @Endpoint("Activate a price list for trade", {
    description:
      "Makes a base price list available to the caller's branch with a minimum order size, so trade accounts can use it. Repeating the call with the same minimum returns the active assignment; changing the minimum of an active assignment is refused.",
    body: input.priceList,
    bodyDescription:
      "`priceListId` is the base list's `id` from `GET /admin/trade/base-price-lists`.",
    response: tradeList,
    ok: "The trade price list is active for the branch (or was already).",
    errors: [
      400,
      [
        404,
        "The base price list does not exist, is inactive, or belongs to another branch.",
      ],
      [409, "The list is already active with a different minimum order size."],
    ],
  })
  @Post("price-lists")
  list(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.list(a, b);
  }
  @Endpoint("List trade accounts", {
    description:
      "Trade accounts on the branch's price lists, newest first, with the customer and price list names.",
    query: input.savedSearch,
    queryNotes: {
      ...pageNotes,
      q: "Part of the business name, or of the customer's name or phone number.",
      id: "Exact trade account `id`, for example one just opened or approved.",
    },
    response: pagedOf(
      objectOf({
        ...tradeAccountFields,
        customer: objectOf({ name: str, phone: phoneNumber }),
        priceList: objectOf({
          minimumUnits: { type: "integer", minimum: 1 },
          priceList: objectOf({ name: str }),
        }),
      }),
    ),
    errors: [400],
  })
  @Get("accounts")
  accounts(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.accounts(a, q);
  }
  @Endpoint("Open a trade account", {
    description:
      "Registers a customer of the branch for trade pricing. The account starts `PENDING` and gets trade prices only after it is approved.",
    body: input.account,
    bodyDescription:
      "`priceListId` is the `id` of a trade price list from `GET /admin/trade/price-lists`, not a base list id.",
    response: objectOf(tradeAccountFields),
    ok: "The trade account was opened as `PENDING`.",
    errors: [
      400,
      [
        404,
        "The customer is not in your branch, or the trade price list is unknown, inactive, or another branch's.",
      ],
      [409, "This customer already has an account on this trade price list."],
    ],
  })
  @Post("accounts")
  account(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.account(a, b);
  }
  @Endpoint("Approve or suspend a trade account", {
    description:
      "Approving gives the customer trade prices; suspending removes them. A customer can have only one approved account per branch.",
    params: { id: uuidParam("Trade account id.") },
    body: input.accountStatus,
    response: objectOf(tradeAccountFields),
    ok: "The trade account after the change.",
    errors: [
      400,
      [404, "No such trade account in your branch."],
      [
        409,
        "Another trade account of this customer is already approved in this branch.",
      ],
    ],
  })
  @Patch("accounts/:id/status")
  change(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.crm.setAccount(a, k, b);
  }
  @Endpoint("Quote a customer's trade price", {
    description:
      "The unit price an approved trade customer of the caller's branch would pay for a quantity of one variant.",
    params: {
      customerId: uuidParam("Customer id."),
      variantId: uuidParam("Product variant id."),
    },
    queryParams: [
      {
        name: "quantity",
        required: true,
        description: "Units to buy, from 1 to 10000.",
        schema: { type: "integer", minimum: 1, maximum: 10000 },
      },
    ],
    response: tradePrice,
    errors: [
      [
        400,
        "The quantity is not a whole number from 1 to 10000, or an id is malformed.",
      ],
      [403, "The customer has no approved trade price for this item."],
      customerMissing,
      [409, "The quantity is below the trade minimum for this item."],
    ],
  })
  @Get("customers/:customerId/prices/:variantId")
  price(
    @Actor() a: Staff,
    @Param("customerId") c: string,
    @Param("variantId") v: string,
    @Query("quantity") qty: string,
  ) {
    return this.crm.price(a, c, v, qty);
  }
  @Endpoint("Show the trade credit policy", {
    description:
      "Credit sales are not offered: the policy always reports `enabled: false`. Needs the `credit.approve` permission.",
    response: objectOf({
      enabled: { type: "boolean", enum: [false] },
      reason: str,
    }),
  })
  @Requires("credit.approve")
  @Get("credit-policy")
  credit() {
    return this.crm.credit();
  }
}

@ApiTags("Trade")
@Controller("store/trade")
class BuyerTradeController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Endpoint("Show my trade price", {
    description:
      "The signed-in buyer's own trade unit price for a quantity of one variant at a branch. It needs a customer session token and an approved trade account at that branch. The response is private and never cached.",
    params: { variantId: uuidParam("Product variant id.") },
    queryParams: [
      {
        name: "branchId",
        required: true,
        description: "The branch whose trade price list applies.",
        schema: uuidSchema,
      },
      {
        name: "quantity",
        required: true,
        description: "Units to buy, from 1 to 10000.",
        schema: { type: "integer", minimum: 1, maximum: 10000 },
      },
    ],
    auth: "customer",
    response: tradePrice,
    ok: "The buyer's unit price for the requested quantity.",
    errors: [
      [
        400,
        "The quantity is not a whole number from 1 to 10000, or an id is malformed.",
      ],
      [401, "The customer session token is missing, invalid or expired."],
      [
        403,
        "The buyer has no approved trade price for this item at this branch.",
      ],
      [409, "The quantity is below the trade minimum for this item."],
    ],
  })
  @Public()
  @Header("Cache-Control", "private, no-store")
  @Get("prices/:variantId")
  price(
    @Req() req: Request,
    @Param("variantId") variantId: string,
    @Query("branchId") branchId: string,
    @Query("quantity") qty: string,
  ) {
    return this.crm.buyerPrice(bearer(req), branchId, variantId, qty);
  }
}

@ApiTags("Communications")
@Requires("communications.manage")
@Controller("admin")
class CommunicationsController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Endpoint("List conversations", {
    description:
      "Customer conversations in the caller's branch, newest first, each with its current assignee. Every channel is handled by hand: this system records the conversation but sends nothing.",
    query: input.recordSearch,
    queryNotes: {
      ...pageNotes,
      q: "Part of the customer's name or phone number.",
    },
    response: pagedOf(
      objectOf({
        id: uuidSchema,
        channel: manualChannel,
        customerId: uuidSchema,
        customer: contact,
        assignments: listOf(assignment),
      }),
      "`assignments` holds only the latest assignment (none when unassigned).",
    ),
    errors: [400],
  })
  @Get("conversations")
  list(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.threads(a, q);
  }
  @Endpoint("Open a conversation with a contact", {
    description:
      "Finds or creates the contact by phone number and opens the conversation for that customer and channel. One conversation exists per branch, customer and channel, so repeating the call returns the same conversation. A phone number that belongs to a contact of another branch is refused; verify them in person and link them first.",
    body: openConversation,
    bodyDescription:
      "`phone` accepts local (`0700 000 000`) or international form and is stored as `+254…`.",
    response: objectOf({
      id: uuidSchema,
      customerId: uuidSchema,
      channel: manualChannel,
    }),
    ok: "The conversation (new or existing).",
    errors: [
      400,
      [
        409,
        "This phone number is already a contact of another branch. Verify them in person and use `POST /admin/customers/link`.",
      ],
    ],
  })
  @Post("conversations")
  open(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.openThread(a, b);
  }
  @Endpoint("List staff who can take conversations", {
    description:
      "Active staff in the caller's branch who hold `communications.manage`, by name. Use it to pick the assignee for a conversation.",
    query: input.pagination,
    queryNotes: pageNotes,
    response: staffMember,
    errors: [400],
  })
  @Get("conversation-assignees")
  assignees(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.assignees(a, q);
  }
  @Endpoint("Show a conversation", {
    description:
      "The conversation with its customer and the latest 100 assignments, notes and order links. Older entries are paged through the notes and links lists.",
    params: conversationParam,
    response: objectOf({
      id: uuidSchema,
      channel: manualChannel,
      customer: contact,
      assignments: listOf(assignment),
      messages: listOf(message),
      touchpoints: listOf(touchpoint),
    }),
    errors: [400, conversationMissing],
  })
  @Get("conversations/:id")
  detail(@Actor() a: Staff, @Param("id") k: string) {
    return this.crm.conversation(a, k);
  }
  @Endpoint("List a conversation's notes", {
    description:
      "The conversation's staff notes, newest first. `q` is accepted but has no effect here.",
    params: conversationParam,
    query: input.recordSearch,
    queryNotes: {
      ...pageNotes,
      q: "Ignored; notes cannot be searched.",
    },
    response: pagedOf(message),
    errors: [400, conversationMissing],
  })
  @Get("conversations/:id/messages")
  messages(@Actor() a: Staff, @Param("id") k: string, @Query() q: unknown) {
    return this.crm.conversationMessages(a, k, q);
  }
  @Endpoint("List a conversation's order links", {
    description:
      "The orders this conversation has been credited with, newest first. `q` is accepted but has no effect here.",
    params: conversationParam,
    query: input.recordSearch,
    queryNotes: {
      ...pageNotes,
      q: "Ignored; links cannot be searched.",
    },
    response: pagedOf(
      objectOf({
        ...touchpointFields,
        order: objectOf({ id: uuidSchema, orderNumber }),
      }),
    ),
    errors: [400, conversationMissing],
  })
  @Get("conversations/:id/links")
  links(@Actor() a: Staff, @Param("id") k: string, @Query() q: unknown) {
    return this.crm.conversationLinks(a, k, q);
  }
  // Order references belong to the customer's profile, so this keeps the profile permission as well.
  @Endpoint("Find the customer's orders to link", {
    description:
      "The conversation customer's own orders in this branch, newest first, each flagged when it is already linked to this conversation. Needs both `communications.manage` and `customers.manage`.",
    params: conversationParam,
    query: input.recordSearch,
    queryNotes: { ...pageNotes, q: "Part of the order number." },
    response: pagedOf(
      objectOf({
        id: uuidSchema,
        orderNumber,
        status: orderStatus,
        createdAt: timestampSchema,
        linked: {
          ...flag,
          description:
            "Whether this conversation is already credited with the order.",
        },
      }),
    ),
    errors: [400, conversationMissing],
  })
  @Requires("communications.manage", "customers.manage")
  @Get("conversations/:id/orders")
  customerOrders(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Query() q: unknown,
  ) {
    return this.crm.conversationOrders(a, k, q);
  }
  @Endpoint("Assign a conversation", {
    description:
      "Hands the conversation to a staff member. The assignee must be an active member of the branch with `communications.manage`. Every assignment is kept; the latest one is current.",
    params: conversationParam,
    body: input.assignment,
    response: assignment,
    ok: "The assignment was recorded.",
    errors: [
      400,
      [
        404,
        "No such conversation in your branch, or the user is not active communications staff of the branch.",
      ],
    ],
  })
  @Post("conversations/:id/assignments")
  assign(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.crm.assign(a, k, b);
  }
  @Endpoint("Add a note to a conversation", {
    description:
      "Records a staff note about what was said. It is kept on the conversation only; nothing is sent to the customer.",
    params: conversationParam,
    body: input.message,
    response: message,
    ok: "The note was recorded.",
    errors: [400, conversationMissing],
  })
  @Post("conversations/:id/messages")
  message(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.crm.message(a, k, b);
  }
  @Endpoint("Credit a conversation with an order", {
    description:
      "Links one of the conversation customer's orders in this branch to the conversation for sales attribution (source from the channel, medium `staff-assisted`). Identify the order by `orderId` or by `orderNumber`, not both. Repeating the same link returns the existing record.",
    params: conversationParam,
    body: input.orderLink,
    response: touchpoint,
    ok: "The order was linked (or the existing identical link is returned).",
    errors: [
      400,
      [
        404,
        "No such conversation in your branch, or the order is not one of this customer's orders in your branch.",
      ],
      [
        409,
        "The conversation channel is not a supported one, or the order is already linked with a different campaign.",
      ],
    ],
  })
  @Post("conversations/:id/orders")
  link(@Actor() a: Staff, @Param("id") k: string, @Body() b: unknown) {
    return this.crm.link(a, k, b);
  }
  @Endpoint("Create a notification template", {
    description:
      "Registers an active template that staff can use for simulated notices. Codes are unique.",
    body: input.template,
    response: objectOf({
      id: uuidSchema,
      code: str,
      channel: contactChannel,
      purpose: consentPurpose,
      active: flag,
    }),
    ok: "The template was created (active).",
    errors: [400, [409, "A template with this code already exists."]],
  })
  @Post("notification-templates")
  template(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.template(a, b);
  }
  @Endpoint("Queue a simulated notice", {
    description:
      "Queues a simulated notice for a customer of the branch from an active template. No message is sent by this call. The customer's latest consent decision for the template's channel and purpose must be granted. `reference` identifies the notice for this customer and template: repeating it returns the existing notice instead of a second one.",
    body: input.notification,
    response: objectOf({
      id: uuidSchema,
      status: {
        ...str,
        description:
          "Delivery state, for example `QUEUED` for a new notice or the current state of the existing one.",
      },
    }),
    ok: "The notice was queued (or the existing notice for this reference is returned).",
    errors: [
      400,
      [
        404,
        "The customer is not in your branch, or the template is unknown, inactive or not a messaging template.",
      ],
      [
        409,
        "The customer's current consent for this channel and purpose is missing or withdrawn.",
      ],
    ],
  })
  @Post("notifications/simulate")
  simulate(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.notify(a, b);
  }
  @Endpoint("List notices", {
    description:
      "Notices for the caller's branch, newest first. The list is not counted: a short page means the end.",
    query: input.noticeList,
    queryNotes: {
      ...pageNotes,
      status: "Show only notices in this delivery state.",
    },
    response: itemsOf(
      objectOf({
        id: uuidSchema,
        template: { ...str, description: "The template code." },
        channel: { type: "string", enum: ["WHATSAPP", "EMAIL", "SMS"] },
        status: {
          ...str,
          description:
            "`QUEUED`, `RETRY`, `FAILED`, `SUPPRESSED` or `RECORDED_OFFLINE`; older rows can also show `SIMULATED`.",
        },
        attempts: count,
        reasonCode: nullable(str),
        createdAt: timestampSchema,
        nextAttemptAt: nullable(timestampSchema),
        recordedAt: nullable(timestampSchema),
      }),
    ),
    errors: [400],
  })
  @Get("notifications")
  notices(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.notices(a, q);
  }
}

@Module({
  controllers: [
    PublicServiceController,
    JobController,
    WorkController,
    CustomerController,
    TradeController,
    BuyerTradeController,
    CommunicationsController,
    WhatsAppIntakeController,
  ],
  providers: [JobService, RelationshipService],
  exports: [JobService, RelationshipService],
})
export class OperationsModule {}
