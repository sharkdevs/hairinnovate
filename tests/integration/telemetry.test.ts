import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { test } from "node:test";
import { makeApp } from "../../apps/api/src/application";
import { assertTestEnvironment } from "../../scripts/test-environment";

test("request events correlate final responses without copying request or error data", async (t) => {
  assertTestEnvironment(process.env);
  const app = await makeApp();
  t.after(() => app.close());
  const marker = `private-${randomUUID()}`;
  app.use("/api/v1/failure", () => {
    throw new Error(marker);
  });
  const closed = new Promise<void>((resolve) => {
    app.use("/abort", (_req: unknown, res: ServerResponse) => {
      res.once("close", resolve);
      res.destroy();
    });
  });
  await app.listen(0, "127.0.0.1");
  const base = `${await app.getUrl()}/api/v1`;
  const log = t.mock.method(console, "log", () => {});
  const ids = new Set<string>();

  async function check(
    path: string,
    operation: string,
    status: number,
    method = "GET",
  ) {
    const response = await fetch(`${base}/${path}?q=${marker}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Request-ID": marker,
        Authorization: `Bearer ${marker}`,
        "X-Test-Signature": marker,
        Cookie: `session=${marker}`,
      },
      body: method === "POST" ? JSON.stringify({ name: marker }) : undefined,
    });
    assert.equal(response.status, status, operation);
    assert.ok(
      response.headers
        .get("cache-control")
        ?.split(/\s*,\s*/)
        .includes("no-store"),
    );
    const id = response.headers.get("x-request-id");
    assert.ok(id && id !== marker && !ids.has(id));
    assert.match(id, /^[0-9a-f-]{36}$/);
    ids.add(id);
    const body = await response.json();
    if (status >= 400) assert.equal(body.requestId, id);
    else assert.deepEqual(body, { status: "ok" });
    assert.equal(log.mock.callCount(), ids.size);
    const args = log.mock.calls.at(-1)!.arguments;
    assert.equal(args.length, 1);
    const event = JSON.parse(args[0]);
    assert.ok(Number.isFinite(event.durationMs) && event.durationMs >= 0);
    assert.equal(new Date(event.time).toISOString(), event.time);
    assert.deepEqual(event, {
      event: "api.request",
      time: event.time,
      requestId: id,
      operation,
      method,
      status,
      durationMs: event.durationMs,
    });
  }

  await check("health", "health", 200);
  await check("admin/dashboard", "dashboard", 401);
  await check("checkout", "checkout", 400, "POST");
  await check("checkout/trade", "trade_checkout", 401, "POST");
  await check(`webhooks/payments/${marker}`, "payment_callback", 400, "POST");
  await check(`orders/${marker}`, "order_lookup", 400);
  await check(`missing/${marker}`, "other", 404);
  await check("failure", "other", 500);

  await assert.rejects(
    fetch(`${await app.getUrl()}/abort`, { method: "POST" }),
    TypeError,
  );
  await closed;
  assert.equal(log.mock.callCount(), ids.size + 1);
  assert.equal(JSON.parse(log.mock.calls.at(-1)!.arguments[0]).status, null);
});
