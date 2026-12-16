export function assertTestEnvironment(env: NodeJS.ProcessEnv) {
  const url = new URL(env.DATABASE_URL ?? "");
  if (
    env.APP_ENV !== "test" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/hair_test" ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.search
  )
    throw new Error(
      "Verification requires a disposable loopback hair_test database without URL overrides.",
    );
  for (const [key, expected] of Object.entries({
    STOREFRONT_URL: "http://127.0.0.1:3100",
    ERP_URL: "http://127.0.0.1:3101",
    API_BASE_URL: "http://127.0.0.1:4100/api/v1",
  })) {
    if (env[key] !== undefined && env[key] !== expected)
      throw new Error(`Verification requires ${key}=${expected}.`);
  }
}
