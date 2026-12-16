import EmbeddedPostgres from "embedded-postgres";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
const url = new URL(process.env.DATABASE_URL);
if (
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  !/^\/hair_(local|test|merchant)$/.test(url.pathname)
) {
  throw new Error(
    "Embedded PostgreSQL only supports loopback hair_local, hair_test or hair_merchant.",
  );
}
const databaseDir = resolve(".local", `${url.pathname.slice(1)}-${url.port}`);
const pg = new EmbeddedPostgres({
  databaseDir,
  user: url.username,
  password: decodeURIComponent(url.password),
  port: Number(url.port),
  persistent: true,
  authMethod: "scram-sha-256",
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "timezone=UTC"],
});
if (!existsSync(resolve(databaseDir, "PG_VERSION"))) await pg.initialise();
await pg.start();
const client = pg.getPgClient("postgres");
try {
  await client.connect();
  const database = url.pathname.slice(1);
  if (
    !(
      await client.query("SELECT 1 FROM pg_database WHERE datname=$1", [
        database,
      ])
    ).rowCount
  )
    await pg.createDatabase(database);
  console.log((await client.query("SELECT version()")).rows[0].version);
} finally {
  await client.end();
}
console.log("Local PostgreSQL ready. Stop with Ctrl+C.");
let closing = false;
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    if (!closing) {
      closing = true;
      await pg.stop();
    }
  });
