import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import helmet from "helmet";
import type { Request, Response, NextFunction } from "express";
import { DatabaseModule } from "./db";
import { StaffGuard } from "./auth/access";
import { AuthController } from "./auth/auth.controller";
import { CatalogueController } from "./catalogue/catalogue.controller";
import { CommerceModule } from "./commerce/commerce.module";
import { InventoryModule } from "./inventory/inventory.module";
import { OperationsModule } from "./operations/operations.module";
import { PlatformController } from "./platform.controller";
import { ApiErrors } from "./errors";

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
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set("X-Request-ID", randomUUID());
    res.set("Cache-Control", "no-store");
    next();
  });
  app.setGlobalPrefix("api/v1");
  app.useGlobalFilters(new ApiErrors());
  const spec = new DocumentBuilder()
    .setTitle("Hair Innovate API")
    .setVersion("1")
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    "api/docs",
    app,
    () => SwaggerModule.createDocument(app, spec),
    {
      ui: process.env.APP_ENV !== "production",
      jsonDocumentUrl: "/api/v1/openapi.json",
    },
  );
  return app;
}
