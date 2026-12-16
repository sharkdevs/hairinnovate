// Read-only fingerprint of a loopback database: each table's row count and an md5 of its sorted rows,
// digested together, for before/after preservation checks around a preview switch or rehearsal.
// Usage: node --env-file=<env file> scripts/db-fingerprint.mjs [private-output.json]
import { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  throw new Error("Fingerprint only a loopback database.");
const db = new PrismaClient();
try {
  const { database, encoding, detail } = await db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      const tables = await tx.$queryRawUnsafe(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
      );
      const detail = {};
      for (const { tablename } of tables) {
        const [row] = await tx.$queryRawUnsafe(
          `SELECT count(*)::int AS n, md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t::text), '')) AS h FROM "${tablename.replaceAll('"', '""')}" t`,
        );
        detail[tablename] = `${row.n}:${row.h}`;
      }
      const [info] = await tx.$queryRawUnsafe(
        "SELECT current_database() AS database, pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname = current_database()",
      );
      return { ...info, detail };
    },
    { timeout: 300_000 },
  );
  const digest = createHash("sha256")
    .update(JSON.stringify(detail))
    .digest("hex");
  const counts = Object.fromEntries(
    Object.entries(detail).map(([k, v]) => [k, Number(v.split(":")[0])]),
  );
  const tables = Object.keys(detail).length;
  if (process.argv[2])
    writeFileSync(
      process.argv[2],
      `${JSON.stringify({ database, encoding, tables, digest, counts, detail }, null, 2)}\n`,
      { flag: "wx", mode: 0o600 },
    );
  console.log(
    JSON.stringify({
      database,
      encoding,
      tables,
      digest,
      products: counts.Product,
      orders: counts.Order,
      movements: counts.InventoryMovement,
    }),
  );
} finally {
  await db.$disconnect();
}
