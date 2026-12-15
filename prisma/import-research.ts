import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
const text = z.string().trim().min(1).max(250);
const common = z.object({
  name: text,
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .max(100),
  sourceUrl: z.url({ protocol: /^https$/ }).max(2048),
  priceConfidence: text,
});
const items = z
  .array(
    common.extend({
      category: text,
      attributes: z.record(
        z.string(),
        z.union([z.string(), z.number(), z.null()]),
      ),
    }),
  )
  .max(1000);
const services = z.array(common).max(250);
export async function importLeads(
  db: PrismaClient,
  products: unknown,
  serviceTypes: unknown,
) {
  const rows = items.parse(products),
    leads = services.parse(serviceTypes);
  return db.$transaction(
    async (tx) => {
      let created = 0;
      for (const [kind, batch] of [
        ["PRODUCT", rows],
        ["SERVICE", leads],
      ] as const) {
        for (const row of batch) {
          const key = { kind, sourceKey: row.slug };
          if (
            await tx.researchLead.findUnique({ where: { kind_sourceKey: key } })
          )
            continue;
          const observations: Prisma.InputJsonObject = {
            name: row.name,
            priceConfidence: row.priceConfidence,
            ...("attributes" in row ? { attributes: row.attributes } : {}),
          };
          let productId: string | undefined;
          if ("category" in row) {
            const cat = await tx.category.upsert({
              where: { slug: row.category },
              create: { name: row.category, slug: row.category },
              update: {},
            });
            const draft = await tx.product.create({
              data: {
                name: row.name,
                slug: `review-${row.slug}`,
                categoryId: cat.id,
                description:
                  "Unverified research draft; requires merchant review.",
                published: false,
              },
            });
            productId = draft.id;
          }
          await tx.researchLead.create({
            data: { ...key, sourceUrl: row.sourceUrl, productId, observations },
          });
          created++;
        }
      }
      return { created, reviewed: rows.length + leads.length };
    },
    { timeout: 60000 },
  );
}
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.pathname !== "/hair_local" ||
    process.env.APP_ENV !== "local"
  )
    throw new Error("Research intake is local-only.");
  const dir = process.argv[2] ?? ".local/research",
    read = async (name: string) =>
      JSON.parse(await readFile(join(dir, name), "utf8"));
  const db = new PrismaClient();
  try {
    console.log(
      await importLeads(
        db,
        await read("catalogue-seed.json"),
        await read("services-seed.json"),
      ),
    );
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module) void main();
