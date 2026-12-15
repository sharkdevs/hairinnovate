import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";

const methods = new Set([
  "GET",
  "HEAD",
  "POST",
  "PATCH",
  "PUT",
  "DELETE",
  "OPTIONS",
]);
const operations = new Map([
  ["/api/v1/health", "health"],
  ["/api/v1/store/products", "catalogue"],
  ["/api/v1/store/products/:slug", "product_detail"],
  ["/api/v1/auth/login", "staff_login"],
  ["/api/v1/admin/dashboard", "dashboard"],
  ["/api/v1/checkout", "checkout"],
  ["/api/v1/checkout/trade", "trade_checkout"],
  ["/api/v1/payments/initiate", "payment_initiate"],
  ["/api/v1/webhooks/payments/:provider", "payment_callback"],
  ["/api/v1/orders/:number", "order_lookup"],
]);

export const requestTelemetry: RequestHandler = (req, res, next) => {
  const start = performance.now();
  const requestId = randomUUID();
  res.set("X-Request-ID", requestId);
  res.set("Cache-Control", "no-store");

  // Node closes the response on both completion and disconnect. Never fall back to a URL.
  res.once("close", () => {
    console.log(
      JSON.stringify({
        event: "api.request",
        time: new Date().toISOString(),
        requestId,
        operation: operations.get(req.route?.path) ?? "other",
        method: methods.has(req.method) ? req.method : "OTHER",
        status: res.writableFinished ? res.statusCode : null,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
      }),
    );
  });
  next();
};
