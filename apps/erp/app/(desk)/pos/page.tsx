import { randomUUID } from "node:crypto";
import { ActionForm } from "@hair/ui/forms";
import { call, has, requirePerm, type List, type Location } from "@/lib/api";
import { makeSale, searchSaleItems } from "@/lib/sale-actions";
import { openedBy, SIGN_IN_FIELD } from "@/lib/sign-in-guard";
import { SaleRegister } from "@/components/sale-register";
import { PageHead } from "@/components/sales-ui";
import type { Option } from "@/components/stock-fields";
export default async function Pos({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const u = await requirePerm("sales.create"),
    { q } = await searchParams;
  await requirePerm("catalogue.read");
  await requirePerm("inventory.read");
  // A ?q= link only seeds the register's own search; later searches stay on this page.
  const [initial, locations, customers] = await Promise.all([
    searchSaleItems(typeof q === "string" ? q : ""),
    call<List<Location>>("admin/locations"),
    has(u, "customers.manage")
      ? call<List<Option & { phone?: string }>>("admin/customers?limit=100")
      : Promise.resolve({ items: [] } as List<Option & { phone?: string }>),
  ]);
  return (
    <div className="sx sx-pos">
      <PageHead title="Point of sale">
        Choose your stock location and items to see the amount due before
        recording a test cash tender.
      </PageHead>
      <ActionForm action={makeSale.bind(null, randomUUID())} className="form">
        <input type="hidden" name={SIGN_IN_FIELD} value={openedBy(u)} />
        <SaleRegister
          initial={initial}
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
    </div>
  );
}
