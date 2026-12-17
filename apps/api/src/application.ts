import "reflect-metadata";
import { type INestApplication, Module } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import helmet from "helmet";
import { DatabaseModule } from "./db";
import { StaffGuard } from "./auth/access";
import { AuthController } from "./auth/auth.controller";
import { CatalogueController } from "./catalogue/catalogue.controller";
import { CommerceModule } from "./commerce/commerce.module";
import { InventoryModule } from "./inventory/inventory.module";
import {
  customerScheme,
  describePermissions,
  mergeHeaderParameters,
  staffScheme,
  tagDescriptions,
} from "./openapi";
import { OperationsModule } from "./operations/operations.module";
import { PlatformController } from "./platform.controller";
import { ApiErrors } from "./errors";
import { requestTelemetry } from "./request-telemetry";

const apiDescription = `Staff, storefront and trade API for Hair Innovate: catalogue, carts and checkout, payments, point of sale, stock ledger, procurement, service jobs, customers, trade pricing and communications.

All routes are served under \`/api/v1\`. The machine-readable document is at \`/api/v1/openapi.json\`; this interactive UI is disabled when \`APP_ENV=production\`.

**Authentication.** Staff call \`POST /auth/login\` and send the returned token as \`Authorization: Bearer <token>\`. Each staff route lists the permissions it needs and answers \`401\` for a missing or expired session and \`403\` for a missing permission. Customers and trade buyers use \`POST /store/auth/login\`. Public routes need no bearer token; some are guarded by a secret capability header instead (\`X-Cart-Token\`, \`X-Order-Token\`, \`X-Service-Token\`).

**Errors.** Every failure has the same JSON body: \`{ "statusCode", "message", "requestId" }\`. \`requestId\` repeats the \`X-Request-ID\` response header. Validation failures are \`400\`, unexpected failures are a generic \`500\`, and each client is rate limited (\`429\`); sign-in is limited more tightly.

**Idempotency.** Commands that move money or stock require an \`Idempotency-Key\` header (a UUID); a few service and enquiry commands accept one optionally. Retrying with the same key and an identical payload repeats the original outcome; the same key with a different payload is a \`409\`.

**Webhooks.** Operations marked **Webhook** are called by an external provider, not by browsers or staff, and are authenticated by the provider signature. Payment webhooks are offline test-provider events in this pilot; no live provider is used. WhatsApp enquiries are simulated by staff only.

Examples in this document are synthetic. Prices are strings with two decimals in KES, and times are ISO 8601.`;

@Module({
  imports: [
    DatabaseModule,
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 600 }]),
    InventoryModule,
    OperationsModule,
    CommerceModule,
  ],
  controllers: [AuthController, CatalogueController, PlatformController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: StaffGuard },
  ],
})
export class AppModule {}
export const apiSpec = (() => {
  const builder = new DocumentBuilder()
    .setTitle("Hair Innovate API")
    .setDescription(apiDescription)
    .setVersion("1")
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        description:
          "Staff session token from `POST /auth/login`, sent as `Authorization: Bearer <token>`.",
      },
      staffScheme,
    )
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        description:
          "Customer session token from `POST /store/auth/login` (also used for trade buyers).",
      },
      customerScheme,
    );
  for (const [name, description] of Object.entries(tagDescriptions))
    builder.addTag(name, description);
  return builder.build();
})();
// Tags must be declared with @ApiTags; deriving them from class names would hide a missing tag.
export const createApiDocument = (app: INestApplication) =>
  describePermissions(
    mergeHeaderParameters(
      SwaggerModule.createDocument(app, apiSpec, { autoTagControllers: false }),
    ),
  );
export async function makeApp() {
  if (
    !["local", "test", "staging", "production"].includes(
      process.env.APP_ENV ?? "",
    )
  )
    throw new Error("Set APP_ENV to an explicit deployment environment");
  const app = await NestFactory.create(AppModule, {
    logger: ["warn", "error"],
    rawBody: true,
  });
  app.use(helmet());
  app.use(requestTelemetry);
  app.setGlobalPrefix("api/v1");
  app.useGlobalFilters(new ApiErrors());
  SwaggerModule.setup("api/docs", app, () => createApiDocument(app), {
    ui: process.env.APP_ENV !== "production",
    jsonDocumentUrl: "/api/v1/openapi.json",
  });
  return app;
}
