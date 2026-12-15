import { Field } from "@hair/ui";
import {
  call,
  has,
  type List,
  type Location,
  type Product,
  type Staff,
  type Stock,
} from "@/lib/api";
export type Option = { id: string; name: string };
export function SelectField({
  label,
  name,
  options,
  optional = false,
}: {
  label: string;
  name: string;
  options: Option[];
  optional?: boolean;
}) {
  return (
    <Field label={label}>
      {options.length || optional ? (
        <select name={name} defaultValue="" required={!optional}>
          <option value="" disabled={!optional}>
            {optional ? "None" : "Choose…"}
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          required
          aria-description="Enter the record identifier."
          maxLength={100}
        />
      )}
    </Field>
  );
}
export async function stockOptions(user: Staff, q = "") {
  const [balances, locs, products] = await Promise.all([
    has(user, "inventory.read")
      ? call<List<Stock>>("admin/inventory?limit=200")
      : Promise.resolve({ items: [] } as List<Stock>),
    has(user, "inventory.read")
      ? call<List<Location>>("admin/inventory/locations?limit=200")
      : Promise.resolve({ items: [] } as List<Location>),
    has(user, "catalogue.read")
      ? call<List<Product>>(
          `admin/products?pageSize=100&q=${encodeURIComponent(q)}`,
        )
      : Promise.resolve({ items: [] } as List<Product>),
  ]);
  const skus = new Map(balances.items.map((b) => [b.variantId, b.sku]));
  for (const p of products.items)
    if (!p.archived)
      for (const v of p.variants) skus.set(v.id, `${p.name} · ${v.sku}`);
  return {
    balances: balances.items,
    locations: locs.items,
    variants: [...skus]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
