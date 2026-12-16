import { randomUUID } from "node:crypto";
import { Field, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { postStock } from "@/lib/stock-actions";
import { SelectField, type Option } from "./stock-fields";
export function ReceiptForm({
  suppliers,
  variants,
  locations,
  orders,
  costs,
}: {
  suppliers: Option[];
  variants: Option[];
  locations: Option[];
  orders?: Option[];
  costs: boolean;
}) {
  return (
    <details>
      <summary>Record goods receipt</summary>
      <ActionForm action={postStock.bind(null, "receipt", randomUUID())}>
        <div className="two">
          <SelectField label="Supplier" name="supplierId" options={suppliers} />
          <SelectField
            label="Receiving location"
            name="locationId"
            options={locations}
          />
          <SelectField label="Variant" name="variantId" options={variants} />
          {orders && (
            <SelectField
              label="Purchase order (optional)"
              name="orderId"
              optional
              options={orders}
            />
          )}
          {costs && (
            <Field label="Unit cost (optional)">
              <input type="number" name="unitCost" min="0" step=".01" />
            </Field>
          )}
          <Field label="Delivery reference">
            <input name="reference" maxLength={120} required />
          </Field>
        </div>
        <fieldset className="stock-receiving">
          <legend>Delivery breakdown</legend>
          <div className="three">
            {["accepted", "damaged", "short"].map((k) => (
              <Field key={k} label={`${statusLabel(k)} units`}>
                <input
                  name={k}
                  type="number"
                  defaultValue={0}
                  min={0}
                  required
                />
              </Field>
            ))}
          </div>
        </fieldset>
        <Submit>Post receipt</Submit>
      </ActionForm>
    </details>
  );
}
