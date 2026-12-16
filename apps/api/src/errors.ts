import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import type { Response } from "express";
@Catch()
export class ApiErrors implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = 500,
      message = "Internal server error";
    if (e instanceof HttpException) {
      status = e.getStatus();
      message = e.message;
    } else if (e instanceof ZodError) {
      status = 400;
      message = e.issues
        .map((i) => `${i.path.join(".") || "request"}: ${i.message}`)
        .join("; ");
    } else if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === "P2025") {
        status = 404;
        message = "Record not found";
      }
      if (["P2002", "P2003", "P2034"].includes(e.code)) {
        status = 409;
        message = "Conflicting record or concurrent change";
      }
    }
    if (status >= 500)
      Logger.error(
        `Unhandled ${e instanceof Error ? e.name : "error"}${e instanceof Prisma.PrismaClientKnownRequestError ? ` (${e.code})` : ""} requestId=${res.get("X-Request-ID")}`,
        "API",
      );
    res.status(status).json({
      statusCode: status,
      message,
      requestId: res.get("X-Request-ID"),
    });
  }
}
