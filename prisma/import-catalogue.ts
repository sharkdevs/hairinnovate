import { readFile } from "node:fs/promises";
import { Prisma, PrismaClient } from "@prisma/client";
import { isCatalogueImage } from "@hair/shared";
import { projectUser, userInclude } from "../apps/api/src/auth/access";
import { postMovement } from "../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../scripts/test-environment";
import {
  cataloguePlan,
  checkReplay,
  localTarget,
  requireEncoding,
  type CataloguePlan,
} from "./catalogue-plan";

const scope = "catalogue.preview";
type Tx = Prisma.TransactionClient;

async function preflight(tx: Tx, plan: CataloguePlan) {
  const slugs = plan.products.map((p) => p.slug);
  const names = plan.products.map((p) => p.name);
  const skus = plan.products.flatMap((p) => p.variants.map((v) => v.sku));
  const collision = await tx.product.findFirst({
    where: {
      OR: [
        { slug: { in: slugs, mode: "insensitive" } },
        { name: { in: names, mode: "insensitive" } },
        {
          variants: {
            some: {
              OR: [
                { sku: { in: skus, mode: "insensitive" } },
                { barcode: { in: skus, mode: "insensitive" } },
              ],
            },
          },
        },
      ],
    },
    select: { id: true },
  });
  if (collision)
    throw new Error("Existing product or option; review before importing.");
  const lead = await tx.researchLead.findFirst({
    where: { kind: "PRODUCT", sourceKey: { in: slugs, mode: "insensitive" } },
    select: { id: true },
  });
  if (lead) throw new Error("Research identity overlap; review privately.");
  const categories = new Map(
    plan.products.map((p) => [p.category.slug, p.category]),
  );
  const existing = await tx.category.findMany({
    where: {
      OR: [
        { slug: { in: [...categories.keys()], mode: "insensitive" } },
        {
          name: {
            in: [...categories.values()].map((c) => c.name),
            mode: "insensitive",
          },
        },
      ],
    },
  });
  for (const c of existing) {
    if (c.archived || categories.get(c.slug)?.name !== c.name)
      throw new Error("Existing category not compatible.");
  }
  return new Map(existing.map((c) => [c.slug, c.id]));
}

export async function importCatalogue(
  db: PrismaClient,
  input: unknown,
  manifest: unknown,
  locationCode: string,
  operator: string,
  approval?: string,
) {
  const testing = process.env.APP_ENV === "test";
  if (testing) assertTestEnvironment(process.env);
  else localTarget(process.env);
  const plan = cataloguePlan(input, manifest, locationCode);
  const { batchId, snapshotDate, digest, products } = plan;
  if (approval !== undefined && (!plan.ready || approval !== digest))
    throw new Error("Missing media or mismatched preview approval.");
  return db.$transaction(
    async (tx) => {
      const [server] = await tx.$queryRaw<
        { encoding: string; database: string; loopback: boolean }[]
      >`SELECT current_setting('server_encoding') AS encoding,
               current_database()::text AS database,
               inet_server_addr() IN ('127.0.0.1'::inet, '::1'::inet) AS loopback`;
      if (
        !server ||
        server.database !== (testing ? "hair_test" : "hair_merchant") ||
        (!testing && !server.loopback)
      )
        throw new Error("Unexpected preview target.");
      requireEncoding(server.encoding, JSON.stringify(products));
      const location = await tx.location.findFirstOrThrow({
        where: { code: locationCode, active: true, branch: { active: true } },
      });
      const operatorRow = await tx.user.findFirstOrThrow({
        where: { email: operator, active: true, branchId: location.branchId },
        include: userInclude,
      });
      const { id: actorId, permissions } = projectUser(operatorRow);
      if (
        !["catalogue.manage", "prices.edit", "inventory.receive"].every((p) =>
          permissions.includes(p),
        )
      )
        throw new Error("Missing catalogue, pricing or inventory permission.");
      const receipt = await tx.idempotencyKey.findFirst({
        where: { OR: [{ id: batchId }, { scope, key: plan.sourceSha256 }] },
      });
      // Replay before checking mutable rows: later edits and sales must survive.
      if (checkReplay(plan, receipt)) return { status: "replay", digest };
      const categories = await preflight(tx, plan);
      if (approval === undefined)
        return { status: plan.ready ? "ready" : "missing media", digest };
      await tx.idempotencyKey.create({
        data: {
          id: batchId,
          scope,
          key: plan.sourceSha256,
          response: { digest },
        },
      });
      const productIds: string[] = [];
      for (const p of products) {
        let categoryId = categories.get(p.category.slug);
        if (!categoryId) {
          const category = await tx.category.create({ data: p.category });
          categoryId = category.id;
          categories.set(category.slug, categoryId);
          await tx.auditEvent.create({
            data: {
              actorId,
              action: "CategoryCreated",
              entityType: "Category",
              entityId: categoryId,
              details: { batchId },
            },
          });
        }
        const published = p.disposition === "publish";
        const product = await tx.product.create({
          data: {
            name: p.name,
            slug: p.slug,
            description: p.description,
            categoryId,
            published,
            attributes: { create: published ? p.attributes : [] },
            media: {
              create: p.media.map((m, position) => ({ ...m, position })),
            },
            variants: {
              create: p.variants.map((v) => ({
                sku: v.sku,
                attributes: v.attributes,
                price: v.priceKes,
                currency: "KES",
                active: published,
              })),
            },
          },
          include: { variants: { select: { id: true, sku: true } } },
        });
        productIds.push(product.id);
        await tx.auditEvent.create({
          data: {
            actorId,
            action: "ProductCreated",
            entityType: "Product",
            entityId: product.id,
            details: { batchId },
          },
        });
        if (!published) continue;
        for (const v of p.variants) {
          if (!v.quantity) continue;
          const variant = product.variants.find((row) => row.sku === v.sku);
          if (!variant) throw new Error("Missing created option.");
          await postMovement(tx, {
            variantId: variant.id,
            locationId: location.id,
            actorId,
            type: "OPENING",
            referenceId: batchId,
            quantityDelta: v.quantity,
            reason: `Local preview snapshot ${snapshotDate}; not current stock`,
          });
        }
        await tx.outboxEvent.create({
          data: {
            type: "ProductPublished",
            aggregateId: product.id,
            payload: { slug: p.slug },
          },
        });
      }
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "CatalogueImported",
          entityType: "CatalogueImport",
          entityId: batchId,
          details: { snapshotDate, locationId: location.id, productIds },
        },
      });
      return { status: "created", digest };
    },
    {
      timeout: 60000,
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

async function main() {
  const datasourceUrl = localTarget(process.env);
  const [catalogue, photos, flag, ...extra] = process.argv.slice(2);
  const operator = process.env.CATALOGUE_OPERATOR;
  const location = process.env.PILOT_LOCATION_CODE;
  if (
    !operator ||
    !location ||
    !catalogue ||
    !photos ||
    extra.length ||
    (flag !== undefined && flag !== "--apply")
  )
    throw new Error(
      "Specify an operator, local preview location, private catalogue and media files, and optionally --apply.",
    );
  const read = async (file: string): Promise<unknown> =>
    JSON.parse(await readFile(file, "utf8"));
  const input = await read(catalogue),
    manifest = await read(photos);
  const plan = cataloguePlan(input, manifest, location);
  if (plan.products.some((p) => p.media.some((m) => !isCatalogueImage(m.url))))
    throw new Error("Install merchant media support before importing.");
  const db = new PrismaClient({ datasourceUrl });
  try {
    const result = await importCatalogue(
      db,
      input,
      manifest,
      location,
      operator,
      flag === "--apply" ? plan.digest : undefined,
    );
    const visible = plan.products.filter((p) => p.disposition === "publish");
    console.log({
      plannedPublishedProducts: visible.length,
      plannedDrafts: plan.products.length - visible.length,
      plannedPublishedOptions: visible.reduce(
        (n, p) => n + p.variants.length,
        0,
      ),
      missingMedia: visible.filter((p) => !p.media.length).length,
      createdBatches: Number(result.status === "created"),
      replayedBatches: Number(result.status === "replay"),
    });
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module)
  void main().catch(() => {
    // Prisma and validation errors may contain private input and database details.
    console.error(
      "Local catalogue import refused. Check target, operator, input, media, collisions and approval privately.",
    );
    process.exitCode = 1;
  });
