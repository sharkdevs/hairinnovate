import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { money, slug, variantAttributes as attributes } from "@hair/validation";
import { availableQuantity, isCatalogueImage } from "@hair/shared";
import type { StaffPrincipal } from "@hair/contracts";
import { Db } from "../db";
import { Actor, Public, Requires } from "../auth/access";
import { researchLeads } from "./research";

const name = z.string().trim().min(1).max(160);
const sku = z.string().trim().min(1).max(100);
const variant = z.strictObject({
  sku,
  price: money,
  currency: z.literal("KES").optional(),
  attributes: attributes.optional(),
  active: z.boolean().optional(),
  barcode: sku.nullable().optional(),
});
const media = z
  .array(
    z.strictObject({
      url: z
        .string()
        .max(2048)
        .refine(
          isCatalogueImage,
          "Expected an approved HTTPS image, a studio illustration or an imported catalogue photo",
        ),
      alt: name,
    }),
  )
  .max(15);
const base = z.strictObject({
  name,
  slug,
  description: z.string().trim().max(8000),
  categoryId: z.uuid(),
  published: z.boolean().optional(),
  media: media.optional(),
});
const create = base.extend({ variants: z.array(variant).min(1).max(100) });
const patch = base.partial().extend({
  variants: z
    .array(variant.partial().extend({ id: z.uuid().optional() }))
    .min(1)
    .max(100)
    .optional(),
});
const category = z.strictObject({
  name,
  slug,
  archived: z.boolean().optional(),
});
const filters = z.strictObject({
  q: z.string().trim().max(120).optional(),
  category: slug.optional(),
  texture: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});
const reviewFilters = filters
  .pick({ q: true, page: true, pageSize: true })
  .extend({
    kind: z.enum(["PRODUCT", "SERVICE"]).optional(),
  });
const sellable = { active: true, price: { gt: 0 }, currency: "KES" };
const draftMarker = "Unverified research draft";
const visible = {
  published: true,
  archived: false,
  category: { archived: false },
  variants: { some: sellable },
  NOT: [
    { description: { contains: draftMarker, mode: "insensitive" } },
    { slug: { startsWith: "review-" }, researchLead: { isNot: null } },
  ],
} satisfies Prisma.ProductWhereInput;
const variantFilter = (
  admin: boolean,
  texture?: string,
  q?: string,
): Prisma.ProductVariantWhereInput => ({
  ...(!admin ? sellable : {}),
  ...(texture ? { attributes: { path: ["Texture"], equals: texture } } : {}),
  ...(q
    ? {
        OR: [
          { sku: { contains: q, mode: "insensitive" } },
          { product: { name: { contains: q, mode: "insensitive" } } },
          { product: { description: { contains: q, mode: "insensitive" } } },
        ],
      }
    : {}),
});
const include = (
  admin: boolean,
  branchId?: string,
  options = variantFilter(admin),
) =>
  ({
    category: { select: { id: true, slug: true, name: true } },
    media: { select: { url: true, alt: true }, orderBy: { position: "asc" } },
    variants: {
      where: options,
      orderBy: { sku: "asc" },
      select: {
        id: true,
        sku: true,
        barcode: true,
        price: true,
        currency: true,
        attributes: true,
        active: true,
        balances: {
          where: {
            location: branchId
              ? { branchId, active: true }
              : {
                  code: process.env.PILOT_LOCATION_CODE ?? "NBO-SHOP",
                  active: true,
                  branch: { active: true },
                },
          },
          select: { onHand: true, reserved: true, unavailable: true },
        },
      },
    },
  }) satisfies Prisma.ProductInclude;
type Loaded = Prisma.ProductGetPayload<{ include: ReturnType<typeof include> }>;
function checkPublication(row: Loaded, imported = false) {
  if (!row.published) return;
  if (
    row.description.toLowerCase().includes(draftMarker.toLowerCase()) ||
    (imported && row.slug.startsWith("review-"))
  )
    throw new BadRequestException(
      "Replace the research draft description and review URL slug before publishing",
    );
  const active = row.variants.filter((v) => v.active);
  if (
    !active.length ||
    active.some((v) => v.price.lte(0) || v.currency !== "KES")
  )
    throw new BadRequestException(
      "A published product needs an active option and every active option needs a positive KES price",
    );
}
function project(row: Loaded, admin: boolean) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    category: row.category,
    media: admin
      ? row.media
      : row.media.filter(({ url }) => isCatalogueImage(url)),
    variants: row.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      price: v.price.toFixed(2),
      currency: v.currency,
      attributes: admin
        ? v.attributes
        : (attributes.safeParse(v.attributes).data ?? {}),
      available: v.balances.reduce((n, b) => n + availableQuantity(b), 0),
      ...(admin ? { active: v.active, barcode: v.barcode } : {}),
    })),
    ...(admin
      ? {
          published: row.published,
          archived: row.archived,
          categoryId: row.categoryId,
        }
      : {}),
  };
}
async function productAttributes(
  tx: Prisma.TransactionClient,
  productId: string,
) {
  const grouped = new Map<string, Set<string>>();
  for (const row of await tx.productVariant.findMany({
    where: { productId, active: true },
    select: { attributes: true },
  })) {
    const data = attributes.parse(row.attributes);
    for (const [key, value] of Object.entries(data)) {
      const values = grouped.get(key) ?? new Set<string>();
      values.add(value);
      grouped.set(key, values);
    }
  }
  await tx.productAttribute.deleteMany({ where: { productId } });
  await tx.productAttribute.createMany({
    data: [...grouped].map(([name, values]) => ({
      name,
      productId,
      values: [...values].sort(),
    })),
  });
}
const audit = (
  tx: Prisma.TransactionClient,
  actor: StaffPrincipal,
  action: string,
  entityType: string,
  entityId: string,
  details?: Prisma.InputJsonValue,
) =>
  tx.auditEvent.create({
    data: { actorId: actor.id, action, entityType, entityId, details },
  });
@ApiTags("Catalogue")
@ApiBearerAuth()
@Controller()
export class CatalogueController {
  constructor(@Inject(Db) private db: Db) {}
  private async list(params: unknown, staff?: StaffPrincipal) {
    const { q, category, texture, page, pageSize } = filters.parse(params);
    // Staff name searches must also find imported drafts without any options.
    const matchOptions = !staff || !!texture;
    const options = variantFilter(
      !!staff,
      texture,
      matchOptions ? q : undefined,
    );
    const where: Prisma.ProductWhereInput = {
      ...(!staff ? visible : {}),
      ...(matchOptions ? { variants: { some: options } } : {}),
      ...(category
        ? {
            category: {
              slug: category,
              ...(!staff ? { archived: false } : {}),
            },
          }
        : {}),
      ...(q && !matchOptions
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
              {
                variants: {
                  some: { sku: { contains: q, mode: "insensitive" } },
                },
              },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.product.findMany({
        where,
        include: include(!!staff, staff?.branchId, options),
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.product.count({ where }),
    ]);
    return { items: rows.map((r) => project(r, !!staff)), total, page };
  }
  @Public() @Get("store/products") shop(@Query() q: unknown) {
    return this.list(q);
  }
  @Public() @Get("store/textures") async textures() {
    const items = await this.db.$queryRaw<{ name: string }[]>`
      SELECT DISTINCT v.attributes->>'Texture' AS name FROM "ProductVariant" v
      JOIN "Product" p ON p.id = v."productId"
      JOIN "Category" c ON c.id = p."categoryId"
      WHERE v.active AND v.price > 0 AND v.currency = 'KES'
        AND p.published AND NOT p.archived AND NOT c.archived
        AND p.description NOT ILIKE ${`%${draftMarker}%`}
        AND NOT (p.slug LIKE 'review-%' AND EXISTS (
          SELECT 1 FROM "ResearchLead" r WHERE r."productId" = p.id
        ))
        AND jsonb_typeof(v.attributes->'Texture') = 'string'
        AND length(v.attributes->>'Texture') BETWEEN 1 AND 100
      ORDER BY name`;
    return { items };
  }
  @Public() @Get("store/products/:slug") async detail(
    @Param("slug") raw: string,
  ) {
    return project(
      await this.db.product.findFirstOrThrow({
        where: { ...visible, slug: slug.parse(raw) },
        include: include(false),
      }),
      false,
    );
  }
  @Public() @Get("store/categories") async categories() {
    return {
      items: await this.db.category.findMany({
        where: { archived: false, products: { some: visible } },
        orderBy: { name: "asc" },
        take: 100,
        select: { id: true, name: true, slug: true },
      }),
    };
  }
  @Requires("catalogue.read") @Get("admin/categories") async allCategories() {
    return {
      items: await this.db.category.findMany({
        orderBy: { name: "asc" },
        take: 100,
      }),
    };
  }
  @Requires("catalogue.manage") @Post("admin/categories") newCategory(
    @Body() body: unknown,
    @Actor() staff: StaffPrincipal,
  ) {
    const data = category.parse(body);
    return this.db.$transaction(async (tx) => {
      const row = await tx.category.create({ data });
      await audit(tx, staff, "CategoryCreated", "Category", row.id);
      return row;
    });
  }
  @Requires("catalogue.manage") @Patch("admin/categories/:id") updateCategory(
    @Param("id") param: string,
    @Body() body: unknown,
    @Actor() staff: StaffPrincipal,
  ) {
    const id = z.uuid().parse(param),
      data = category.partial().parse(body);
    return this.db.$transaction(async (tx) => {
      const row = await tx.category.update({ where: { id }, data });
      await audit(tx, staff, "CategoryUpdated", "Category", id);
      return row;
    });
  }
  @Requires("catalogue.manage")
  @Get("admin/research-leads")
  review(@Query() query: unknown, @Actor() staff: StaffPrincipal) {
    return researchLeads(
      this.db,
      staff.permissions.includes("services.manage"),
      reviewFilters.parse(query),
    );
  }
  @Requires("catalogue.read") @Get("admin/products") adminList(
    @Query() q: unknown,
    @Actor() staff: StaffPrincipal,
  ) {
    return this.list(q, staff);
  }
  @Requires("catalogue.read") @Get("admin/products/:id") async adminDetail(
    @Param("id") raw: string,
    @Actor() staff: StaffPrincipal,
  ) {
    return project(
      await this.db.product.findUniqueOrThrow({
        where: { id: z.uuid().parse(raw) },
        include: include(true, staff.branchId),
      }),
      true,
    );
  }
  @Requires("catalogue.manage", "prices.edit")
  @Post("admin/products")
  newProduct(@Body() body: unknown, @Actor() staff: StaffPrincipal) {
    const { media, variants, ...data } = create.parse(body);
    return this.db.$transaction(async (tx) => {
      await tx.category.findFirstOrThrow({
        where: { id: data.categoryId, archived: false },
      });
      const row = await tx.product.create({
        data: {
          ...data,
          media: { create: media?.map((m, position) => ({ ...m, position })) },
          variants: { create: variants },
        },
        include: include(true, staff.branchId),
      });
      checkPublication(row);
      await productAttributes(tx, row.id);
      await audit(tx, staff, "ProductCreated", "Product", row.id);
      if (row.published)
        await tx.outboxEvent.create({
          data: {
            type: "ProductPublished",
            aggregateId: row.id,
            payload: { slug: row.slug },
          },
        });
      return project(row, true);
    });
  }
  @Requires("catalogue.manage")
  @Patch("admin/products/:id")
  update(
    @Param("id") raw: string,
    @Body() body: unknown,
    @Actor() staff: StaffPrincipal,
  ) {
    const id = z.uuid().parse(raw),
      { media, variants, ...data } = patch.parse(body);
    if (
      variants?.some(
        (v) => v.price !== undefined || v.currency !== undefined || !v.id,
      ) &&
      !staff.permissions.includes("prices.edit")
    )
      throw new ForbiddenException("Price permission required");
    return this.db.$transaction(async (tx) => {
      if (data.categoryId)
        await tx.category.findFirstOrThrow({
          where: { id: data.categoryId, archived: false },
        });
      const previous = await tx.product.findUniqueOrThrow({
        where: { id },
        select: { published: true, researchLead: { select: { id: true } } },
      });
      await tx.product.update({
        where: { id, archived: false },
        data: {
          ...data,
          // Serialize option-only edits with publication on the parent row.
          ...(variants ? { updatedAt: new Date() } : {}),
          ...(media
            ? {
                media: {
                  deleteMany: {},
                  create: media.map((m, position) => ({ ...m, position })),
                },
              }
            : {}),
        },
      });
      for (const { id: variantId, ...v } of variants ?? []) {
        if (variantId) {
          const old = await tx.productVariant.findUniqueOrThrow({
            where: { id: variantId, productId: id },
          });
          await tx.productVariant.update({
            where: { id: variantId, productId: id },
            data: v,
          });
          if (v.price !== undefined && !old.price.eq(v.price))
            await audit(
              tx,
              staff,
              "VariantPriceChanged",
              "ProductVariant",
              variantId,
              {
                before: old.price.toFixed(2),
                after: v.price,
                currency: old.currency,
              },
            );
        } else
          await tx.productVariant.create({
            data: { ...variant.parse(v), productId: id },
          });
      }
      if (variants) await productAttributes(tx, id);
      const row = await tx.product.findUniqueOrThrow({
        where: { id },
        include: include(true, staff.branchId),
      });
      checkPublication(row, !!previous.researchLead);
      if (!previous.published && row.published)
        await tx.outboxEvent.create({
          data: {
            type: "ProductPublished",
            aggregateId: id,
            payload: { slug: row.slug },
          },
        });
      await audit(tx, staff, "ProductUpdated", "Product", id);
      return project(row, true);
    });
  }
  @Requires("catalogue.manage") @Delete("admin/products/:id") archive(
    @Param("id") raw: string,
    @Actor() staff: StaffPrincipal,
  ) {
    const id = z.uuid().parse(raw);
    return this.db.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: { archived: true, published: false },
      });
      await audit(tx, staff, "ProductArchived", "Product", id);
      return { id };
    });
  }
}
