import { PrismaClient } from "@prisma/client";
import { catalogueSnapshotDate } from "@hair/shared";
import { hashPassword } from "../apps/api/src/auth/password";
import { roles } from "../apps/api/src/auth/roles";
import { postMovement } from "../apps/api/src/inventory/ledger";
import { seedOfflineNoticeTemplates } from "../apps/api/src/operations/notice-templates";
const db = new PrismaClient();
const url = new URL(process.env.DATABASE_URL ?? "");
const password = process.env.SEED_PASSWORD;
// --baseline: staff, branch, service types and the synthetic shopper only, for a merchant preview
// database whose catalogue comes from the reviewed import, never from synthetic samples.
const baseline = process.argv.includes("--baseline");
if (
  !["local", "test"].includes(process.env.APP_ENV ?? "") ||
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
  !(baseline
    ? url.pathname === "/hair_merchant" && process.env.APP_ENV === "local"
    : /^\/hair_(local|test)$/.test(url.pathname)) ||
  !password ||
  password.length < 16
) {
  throw new Error(
    "Seed is restricted to loopback hair_local/hair_test (or --baseline on a local hair_merchant) and a generated SEED_PASSWORD.",
  );
}
// The merchant baseline is a dated, location-neutral stock sheet, never a showroom's live stock.
const snapshot = baseline ? catalogueSnapshotDate(process.env) : null;
const snapshotLocation = process.env.PILOT_LOCATION_CODE ?? "";
if (baseline && (!snapshot || !/^[A-Z0-9-]{3,40}$/.test(snapshotLocation)))
  throw new Error(
    "--baseline needs CATALOGUE_SNAPSHOT_DATE and an upper-case PILOT_LOCATION_CODE for the stock sheet.",
  );
const site = snapshot
  ? {
      organisation: "Catalogue preview",
      branch: { code: "PREVIEW", name: "Catalogue preview" },
      location: {
        code: snapshotLocation,
        name: `Stock sheet ${snapshot} (not live)`,
      },
      staffPrefix: "Preview",
      services: [
        ["Service assessment", "SERVICE"],
        ["Custom wig consultation", "CUSTOM_WIG"],
      ],
    }
  : {
      organisation: "Synthetic pilot",
      branch: { code: "NBO", name: "Demo Nairobi" },
      location: { code: "NBO-SHOP", name: "Demo shop" },
      staffPrefix: "Demo",
      services: [
        ["Demo service assessment", "SERVICE"],
        ["Demo custom wig consultation", "CUSTOM_WIG"],
      ],
    };
async function seed(secret: string) {
  const hashes = await Promise.all(
    Object.keys(roles).map(() => hashPassword(secret)),
  );
  const customerHash = await hashPassword(secret);
  await db.$transaction(
    async (tx) => {
      await seedOfflineNoticeTemplates(tx);
      const org = await tx.organisation.upsert({
        where: { code: "HHC" },
        update: {},
        create: { code: "HHC", name: site.organisation },
      });
      const branch = await tx.branch.upsert({
        where: { code: site.branch.code },
        update: {},
        create: { ...site.branch, organisationId: org.id },
      });
      const loc = await tx.location.upsert({
        where: { code: site.location.code },
        update: {},
        create: { ...site.location, branchId: branch.id },
      });
      if (!baseline)
        await tx.location.upsert({
          where: { code: "NBO-STORE" },
          update: {},
          create: {
            code: "NBO-STORE",
            name: "Demo storeroom",
            branchId: branch.id,
          },
        });
      let index = 0,
        adminId = "";
      for (const [code, caps] of Object.entries(roles)) {
        const role = await tx.role.upsert({
          where: { code },
          create: { code },
          update: {},
        });
        for (const perm of new Set(caps)) {
          const p = await tx.permission.upsert({
            where: { code: perm },
            create: { code: perm },
            update: {},
          });
          await tx.rolePermission.upsert({
            where: {
              roleId_permissionId: { roleId: role.id, permissionId: p.id },
            },
            create: { roleId: role.id, permissionId: p.id },
            update: {},
          });
        }
        const email = `${code}@example.test`;
        const user = await tx.user.upsert({
          where: { email },
          update: {},
          create: {
            name: `${site.staffPrefix} ${code}`,
            email,
            passwordHash: hashes[index++],
            branchId: branch.id,
            roles: { create: { roleId: role.id } },
          },
        });
        if (code === "admin") adminId = user.id;
      }
      const customer = await tx.customer.upsert({
        where: { phone: "+254700000901" },
        update: {},
        create: {
          phone: "+254700000901",
          name: "Synthetic shopper",
          email: "customer@example.test",
          passwordHash: customerHash,
        },
      });
      await tx.customerBranch.upsert({
        where: {
          customerId_branchId: { customerId: customer.id, branchId: branch.id },
        },
        create: { customerId: customer.id, branchId: branch.id },
        update: {},
      });
      for (const [
        slug,
        name,
        sku,
        texture,
        length,
        price,
        category,
        description,
      ] of [
        [
          "sample-studio-wig",
          "Sample Studio Wig",
          "SYN-WIG-01",
          "Wave",
          "16 in",
          "100.00",
          "Wigs",
          "Long, loose waves with a side part.",
        ],
        [
          "sample-straight-bob",
          "Sample Straight Bob",
          "SYN-WIG-02",
          "Straight",
          "10 in",
          "120.00",
          "Wigs",
          "A smooth chin-length bob with a clean, blunt line.",
        ],
        [
          "sample-curl-halo",
          "Sample Curl Halo",
          "SYN-WIG-03",
          "Curly",
          "12 in",
          "135.00",
          "Wigs",
          "A rounded silhouette shaped by tightly defined curls.",
        ],
        [
          "sample-yaki-bundle",
          "Sample Yaki Bundle",
          "SYN-BND-01",
          "Yaki",
          "18 in",
          "85.00",
          "Bundles",
          "A full, elongated bundle with a finely crimped texture.",
        ],
      ] as const) {
        // A merchant preview gets its catalogue only from the reviewed import.
        if (baseline) break;
        const c = await tx.category.upsert({
          where: { slug: category.toLowerCase() },
          create: { slug: category.toLowerCase(), name: category },
          update: {},
        });
        const product = await tx.product.upsert({
          where: { slug },
          update: {},
          create: {
            name,
            slug,
            description: `${description} Synthetic studio sample; not client inventory or a retail offer.`,
            categoryId: c.id,
            published: true,
          },
        });
        const v = await tx.productVariant.upsert({
          where: { sku },
          update: {},
          create: {
            productId: product.id,
            sku,
            price,
            currency: "KES",
            attributes: { Texture: texture, Length: length },
          },
        });
        if (v.productId !== product.id)
          throw new Error(
            `Synthetic SKU ${sku} already belongs to a different product`,
          );
        // Upgrade only the original pilot fixture, not subsequent staff edits.
        if (sku === "SYN-WIG-01") {
          await tx.productVariant.updateMany({
            where: {
              id: v.id,
              attributes: { equals: { Texture: "Sample wave" } },
            },
            data: { attributes: { Texture: texture, Length: length } },
          });
        }
        const art = `/illustrations/${texture.toLowerCase()}.svg`;
        if (
          !(await tx.productMedia.count({ where: { productId: product.id } }))
        ) {
          await tx.productMedia.create({
            data: {
              productId: product.id,
              url: art,
              alt: `Studio illustration of the ${texture.toLowerCase()} sample`,
            },
          });
        }
        await postMovement(tx, {
          variantId: v.id,
          locationId: loc.id,
          referenceId: v.id,
          actorId: adminId,
          type: "OPENING",
          quantityDelta: 40,
          reason: "Synthetic opening stock",
        });
      }
      for (const [name, kind] of site.services) {
        await tx.serviceType.upsert({
          where: { name },
          create: { name, kind },
          update: {},
        });
      }
    },
    { timeout: 30000 },
  );
  console.log(
    baseline
      ? "Synthetic staff, shopper and service types are ready; no catalogue was added."
      : "Synthetic staff, shopper, service types and opening movement are ready.",
  );
}
seed(password).finally(() => db.$disconnect());
