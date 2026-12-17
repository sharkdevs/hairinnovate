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
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { money, slug, variantAttributes as attributes } from "@hair/validation";
import { availableQuantity, isCatalogueImage } from "@hair/shared";
import type { StaffPrincipal } from "@hair/contracts";
import { Db } from "../db";
import { Actor, Public, Requires } from "../auth/access";
import { pilotLocationCode } from "../inventory/pilot-location";
import {
  Endpoint,
  itemsOf,
  listOf,
  moneySchema,
  objectOf,
  uuidParam,
  uuidSchema,
} from "../openapi";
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
                  code: pilotLocationCode(),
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
const optionAttributes = {
  type: "object",
  additionalProperties: { type: "string" },
  example: { Texture: "Straight", Length: "18 inch" },
} as const;
const categoryRow = objectOf({
  id: uuidSchema,
  slug: { type: "string", example: "wigs" },
  name: { type: "string", example: "Wigs" },
  archived: { type: "boolean" },
});
const productCategory = objectOf({
  id: uuidSchema,
  slug: { type: "string", example: "wigs" },
  name: { type: "string", example: "Wigs" },
});
const mediaItem = objectOf({
  url: {
    type: "string",
    description:
      "An approved HTTPS image, studio illustration or imported catalogue photo.",
  },
  alt: { type: "string" },
});
const shopOption = {
  id: uuidSchema,
  sku: { type: "string", example: "WIG-001-18" },
  price: { ...moneySchema, description: "Selling price with two decimals." },
  currency: { type: "string", example: "KES" },
  attributes: optionAttributes,
  available: {
    type: "integer",
    description:
      "Units that can be sold now at the shop location (on hand less reserved and unavailable).",
  },
} as const;
const shopProductProperties = {
  id: uuidSchema,
  name: { type: "string" },
  slug: { type: "string", example: "sample-lace-wig" },
  description: { type: "string" },
  category: productCategory,
  media: listOf(mediaItem),
} as const;
const shopProduct = objectOf({
  ...shopProductProperties,
  variants: listOf(objectOf(shopOption)),
});
const adminProduct = objectOf({
  ...shopProductProperties,
  variants: listOf(
    objectOf({
      ...shopOption,
      active: { type: "boolean" },
      barcode: { type: "string", nullable: true },
    }),
  ),
  published: { type: "boolean" },
  archived: { type: "boolean" },
  categoryId: uuidSchema,
});
const filterNotes = {
  q: "Search text matched against product name, description and SKU.",
  category: "Category slug.",
  texture: "Only options whose Texture attribute equals this value.",
  page: "1-based page number.",
  pageSize: "Products per page.",
};
const productPage = (item: typeof shopProduct) =>
  objectOf({
    items: listOf(item),
    total: { type: "integer", minimum: 0 },
    page: { type: "integer", minimum: 1 },
  });
@ApiTags("Catalogue")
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
  @Endpoint("Browse the storefront catalogue", {
    description:
      "Published, non-archived products with at least one active option priced above zero in KES. Research drafts are never listed. Prices and availability are customer-safe; cost and internal fields are never returned.",
    query: filters,
    queryNotes: filterNotes,
    response: productPage(shopProduct),
    errors: [400],
  })
  @Public()
  @Get("store/products")
  shop(@Query() q: unknown) {
    return this.list(q);
  }
  @Endpoint("List storefront textures", {
    description:
      "Distinct Texture values across sellable options of published products, for the storefront texture filter.",
    response: itemsOf(
      objectOf({ name: { type: "string", example: "Straight" } }),
    ),
  })
  @Public()
  @Get("store/textures")
  async textures() {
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
  @Endpoint("Show a storefront product", {
    description:
      "One published product by its URL slug, with its sellable options. Unpublished, archived and draft products behave as if they do not exist.",
    params: { slug: "The product's URL slug." },
    response: shopProduct,
    errors: [
      [400, "The slug is malformed."],
      [404, "No visible product has this slug."],
    ],
  })
  @Public()
  @Get("store/products/:slug")
  async detail(@Param("slug") raw: string) {
    return project(
      await this.db.product.findFirstOrThrow({
        where: { ...visible, slug: slug.parse(raw) },
        include: include(false),
      }),
      false,
    );
  }
  @Endpoint("List storefront categories", {
    description:
      "Non-archived categories that contain at least one visible product.",
    response: itemsOf(productCategory),
  })
  @Public()
  @Get("store/categories")
  async categories() {
    return {
      items: await this.db.category.findMany({
        where: { archived: false, products: { some: visible } },
        orderBy: { name: "asc" },
        take: 100,
        select: { id: true, name: true, slug: true },
      }),
    };
  }
  @Endpoint("List all categories", {
    description:
      "Every category including archived ones, by name (at most 100).",
    response: itemsOf(categoryRow),
  })
  @Requires("catalogue.read")
  @Get("admin/categories")
  async allCategories() {
    return {
      items: await this.db.category.findMany({
        orderBy: { name: "asc" },
        take: 100,
      }),
    };
  }
  @Endpoint("Create a category", {
    description: "Adds a category. The change is audited.",
    body: category,
    response: categoryRow,
    ok: "The created category.",
    errors: [
      [400, "The name or slug is invalid."],
      [409, "The slug is already used by another category."],
    ],
  })
  @Requires("catalogue.manage")
  @Post("admin/categories")
  newCategory(@Body() body: unknown, @Actor() staff: StaffPrincipal) {
    const data = category.parse(body);
    return this.db.$transaction(async (tx) => {
      const row = await tx.category.create({ data });
      await audit(tx, staff, "CategoryCreated", "Category", row.id);
      return row;
    });
  }
  @Endpoint("Update or archive a category", {
    description:
      "Changes any of name, slug and archived. Archiving hides the category from the storefront. The change is audited.",
    params: { id: uuidParam("Category id.") },
    body: category.partial(),
    response: categoryRow,
    ok: "The updated category.",
    errors: [
      [400, "The id or body is invalid."],
      [404, "No category has this id."],
      [409, "The slug is already used by another category."],
    ],
  })
  @Requires("catalogue.manage")
  @Patch("admin/categories/:id")
  updateCategory(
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
  @Endpoint("Review imported research leads", {
    description:
      "Unverified catalogue research drafts imported for staff review, newest first, with the product each lead created. Service leads are only listed to staff who also hold `services.manage`.",
    query: reviewFilters,
    queryNotes: {
      q: "Text matched against the source key, the observed name and the product name.",
      page: filterNotes.page,
      pageSize: filterNotes.pageSize,
      kind: "Restrict to PRODUCT or SERVICE leads. SERVICE needs `services.manage`.",
    },
    response: objectOf({
      items: listOf(
        objectOf({
          id: uuidSchema,
          kind: { type: "string", enum: ["PRODUCT", "SERVICE"] },
          product: {
            ...objectOf({
              id: uuidSchema,
              name: { type: "string" },
              published: { type: "boolean" },
              archived: { type: "boolean" },
            }),
            nullable: true,
          },
          source: {
            type: "string",
            nullable: true,
            description:
              "The public source's origin and path only; credentials and query strings are removed.",
          },
          name: { type: "string", nullable: true },
          priceConfidence: { type: "string", nullable: true },
          attributes: {
            type: "object",
            additionalProperties: true,
            description: "Up to 50 observed attributes.",
          },
        }),
      ),
      total: { type: "integer", minimum: 0 },
      page: { type: "integer", minimum: 1 },
      pageSize: { type: "integer", minimum: 1 },
    }),
    errors: [
      400,
      [403, "SERVICE leads were requested without `services.manage`."],
    ],
  })
  @Requires("catalogue.manage")
  @Get("admin/research-leads")
  review(@Query() query: unknown, @Actor() staff: StaffPrincipal) {
    return researchLeads(
      this.db,
      staff.permissions.includes("services.manage"),
      reviewFilters.parse(query),
    );
  }
  @Endpoint("Search catalogue products (staff view)", {
    description:
      "All products including unpublished and archived ones, with every option, barcode and publication flags. Availability is counted at the caller's branch.",
    query: filters,
    queryNotes: filterNotes,
    response: productPage(adminProduct),
    errors: [400],
  })
  @Requires("catalogue.read")
  @Get("admin/products")
  adminList(@Query() q: unknown, @Actor() staff: StaffPrincipal) {
    return this.list(q, staff);
  }
  @Endpoint("Show a product (staff view)", {
    params: { id: uuidParam("Product id.") },
    response: adminProduct,
    errors: [
      [400, "The id is malformed."],
      [404, "No product has this id."],
    ],
  })
  @Requires("catalogue.read")
  @Get("admin/products/:id")
  async adminDetail(@Param("id") raw: string, @Actor() staff: StaffPrincipal) {
    return project(
      await this.db.product.findUniqueOrThrow({
        where: { id: z.uuid().parse(raw) },
        include: include(true, staff.branchId),
      }),
      true,
    );
  }
  @Endpoint("Create a product", {
    description:
      "Creates a product with at least one option. Requires both `catalogue.manage` and `prices.edit` because options carry prices. A published product must have an active option priced above zero in KES and must not carry the research-draft description; publishing queues a `ProductPublished` event. The change is audited.",
    body: create,
    response: adminProduct,
    ok: "The created product.",
    errors: [
      [400, "Invalid body, or the publication rules are not met."],
      [404, "The category does not exist or is archived."],
      [409, "The slug, an option SKU or a barcode is already in use."],
    ],
  })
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
  @Endpoint("Update a product", {
    description:
      "Partial update of product fields, media and options. When `variants` is sent, entries with an `id` update that option and entries without one add a new option (which needs a price). Changing a price or currency, or adding an option, also requires `prices.edit`; price changes are audited. Publication rules are re-checked, and the first publication queues a `ProductPublished` event.",
    params: { id: uuidParam("Product id.") },
    body: patch,
    response: adminProduct,
    ok: "The updated product.",
    errors: [
      [400, "Invalid id or body, or the publication rules are not met."],
      [403, "The change touches prices or adds options without `prices.edit`."],
      [404, "The product, option or category does not exist."],
      [409, "The slug, an option SKU or a barcode is already in use."],
    ],
  })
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
  @Endpoint("Archive a product", {
    description:
      "Archives and unpublishes the product so it leaves the storefront; nothing is deleted. The change is audited.",
    params: { id: uuidParam("Product id.") },
    response: objectOf({ id: uuidSchema }),
    ok: "The archived product's id.",
    errors: [
      [400, "The id is malformed."],
      [404, "No product has this id."],
    ],
  })
  @Requires("catalogue.manage")
  @Delete("admin/products/:id")
  archive(@Param("id") raw: string, @Actor() staff: StaffPrincipal) {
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
