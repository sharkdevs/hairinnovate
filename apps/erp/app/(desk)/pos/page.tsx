import { randomUUID } from "node:crypto";
import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm } from "@hair/ui/forms";
import {
  call,
  has,
  requirePerm,
  type List,
  type Location,
  type Product,
} from "@/lib/api";
import { makeSale } from "@/lib/sale-actions";
import { SaleRegister } from "@/components/sale-register";
import type { Option } from "@/components/stock-fields";
export default async function Pos({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const u = await requirePerm("sales.create"),
    { q = "" } = await searchParams;
  await requirePerm("catalogue.read");
  await requirePerm("inventory.read");
  const [products, locations, customers] = await Promise.all([
    call<List<Product>>(
      `admin/products?pageSize=100&q=${encodeURIComponent(String(q).slice(0, 120))}`,
    ),
    call<List<Location>>("admin/locations"),
    has(u, "customers.manage")
      ? call<List<Option & { phone?: string }>>("admin/customers?limit=100")
      : Promise.resolve({ items: [] } as List<Option & { phone?: string }>),
  ]);
  const variants = products.items
    .filter((p) => p.published && !p.archived)
    .flatMap((p) =>
      p.variants
        .filter((v) => v.active !== false)
        .map((v) => ({
          id: v.id,
          name: p.name,
          sku: v.sku,
        })),
    );
  return (
    <>
      <Heading eyebrow="Branch sales / Register" title="Point of sale">
        Choose your stock location and items to see the amount due before
        recording a test cash tender.
      </Heading>
      {(products.total ?? 0) > 100 || q ? (
        <form action="/pos" className="panel row">
          <Field label="Search full catalogue">
            <input name="q" defaultValue={q} maxLength={120} />
          </Field>
          <button className="button secondary">Find products</button>
        </form>
      ) : null}
      {!variants.length ? (
        <Empty title="No sellable options">
          Published variants are needed to open a sale.
        </Empty>
      ) : (
        <ActionForm action={makeSale.bind(null, randomUUID())} className="form">
          <SaleRegister
            variants={variants}
            locations={locations.items.map(({ id, name }) => ({ id, name }))}
            customers={customers.items.map(({ id, name, phone }) => ({
              id,
              name,
              phone,
            }))}
            canChooseCustomer={has(u, "customers.manage")}
            canTrade={has(u, "customers.manage") && has(u, "trade.manage")}
            canDiscount={has(u, "discount.apply")}
          />
        </ActionForm>
      )}
    </>
  );
}
