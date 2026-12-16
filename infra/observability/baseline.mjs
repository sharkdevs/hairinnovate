import { get } from "node:http";

const args = process.argv.slice(2);
const [api, storefront, staff, samples = 10] = args.map(Number);
if (
  args.length < 3 ||
  args.length > 4 ||
  !args.every((arg) => /^[1-9]\d{0,4}$/.test(arg)) ||
  ![api, storefront, staff].every((port) => port >= 1024 && port <= 65535) ||
  samples > 50
) {
  console.error(
    "Usage: node baseline.mjs API_PORT SHOP_PORT ERP_PORT [SAMPLES:1-50]",
  );
  process.exit(2);
}

const targets = {
  health: [api, "/api/v1/health", (body) => JSON.parse(body)?.status === "ok"],
  catalogue: [
    api,
    "/api/v1/store/products",
    (body) => Array.isArray(JSON.parse(body)?.items),
  ],
  home: [
    storefront,
    "/",
    (body) =>
      body.includes('class="studio-home"') &&
      !body.includes("catalogue-warning"),
  ],
  shop: [storefront, "/shop", (body) => body.includes("The catalogue")],
  staff_login: [staff, "/login", (body) => body.includes("Welcome back")],
};

function probe([port, path, valid]) {
  const signal = AbortSignal.timeout(10_000);
  const options = { hostname: "127.0.0.1", port, path, signal, agent: false };
  return new Promise((resolve, reject) => {
    const failed = () => resolve(signal.aborted ? "timeout" : "transport");
    const request = get(options, (response) => {
      response.on("error", failed);
      if (response.statusCode !== 200) {
        resolve(`http_${response.statusCode}`);
        response.destroy();
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > 2 * 1024 * 1024) {
          resolve("oversize");
          response.destroy();
        } else chunks.push(chunk);
      });
      response.on("end", () => {
        try {
          resolve(
            valid(Buffer.concat(chunks).toString("utf8"))
              ? "ok"
              : "invalid_body",
          );
        } catch (error) {
          if (error instanceof SyntaxError) resolve("invalid_body");
          else reject(error);
        }
      });
    });
    request.on("error", failed);
  });
}

const results = {};
for (const [name, target] of Object.entries(targets)) {
  const durations = [];
  const failures = {};
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    const outcome = await probe(target);
    if (outcome === "ok") durations.push(performance.now() - start);
    else failures[outcome] = (failures[outcome] ?? 0) + 1;
  }
  if (durations.length !== samples) process.exitCode = 1;
  durations.sort((a, b) => a - b);
  const percentile = (p) =>
    durations.length
      ? Math.round(durations[Math.ceil(p * durations.length) - 1] * 100) / 100
      : null;
  results[name] = {
    ok: durations.length,
    failures,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}
console.log(JSON.stringify({ samples, results }));
