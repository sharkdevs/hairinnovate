import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { test } from "node:test";

async function run(...args: string[]) {
  const child = spawn(process.execPath, [
    resolve("infra", "observability", "baseline.mjs"),
    ...args,
  ]);
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => (output += chunk));
  const [code] = await once(child, "close");
  assert.doesNotMatch(output, /private-marker/);
  return { code, output };
}

test("loopback probe measures completed GETs and reports failures without following redirects", async (t) => {
  let failing = false;
  const paths: string[] = [];
  const server = createServer((req, res) => {
    paths.push(`${req.method} ${req.url}`);
    switch (req.url) {
      case "/api/v1/health":
        return res.end(JSON.stringify({ status: failing ? "down" : "ok" }));
      case "/api/v1/store/products":
        return res.end(failing ? "private-marker" : '{"items":[],"total":0}');
      case "/":
        return res.end('<div class="studio-home">private-marker</div>');
      case "/shop":
        if (failing) res.writeHead(302, { Location: "/private-marker" });
        return res.end("The catalogue");
      case "/login":
        if (failing) res.statusCode = 503;
        return res.end("Welcome back");
      default:
        return res.end("private-marker");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = String(address.port);
  const good = await run(port, port, port, "2");
  assert.equal(good.code, 0, good.output);
  const report = JSON.parse(good.output);
  assert.equal(report.samples, 2);
  assert.equal(Object.keys(report.results).length, 5);
  for (const row of Object.values<{ ok: number; p50Ms: number; p95Ms: number }>(
    report.results,
  )) {
    assert.equal(row.ok, 2);
    assert.ok(
      Number.isFinite(row.p50Ms) && row.p50Ms >= 0 && row.p95Ms >= row.p50Ms,
    );
  }
  failing = true;
  const bad = await run(port, port, port, "1");
  assert.equal(bad.code, 1);
  const { results } = JSON.parse(bad.output);
  assert.deepEqual(results.health.failures, { invalid_body: 1 });
  assert.deepEqual(results.catalogue.failures, { invalid_body: 1 });
  assert.deepEqual(results.shop.failures, { http_302: 1 });
  assert.deepEqual(results.staff_login.failures, { http_503: 1 });
  assert.equal(results.staff_login.p95Ms, null);
  assert.equal(results.home.ok, 1);
  assert.equal(paths.length, 15);
  assert.ok(
    paths.every(
      (path) => path.startsWith("GET ") && !path.includes("private-marker"),
    ),
  );
});

test("probe rejects URL inputs and excessive samples without echoing arguments", async () => {
  assert.equal((await run("http://private-marker", "3200", "3201")).code, 2);
  assert.equal((await run("4200", "3200", "3201", "51")).code, 2);
});
