import type { CommerceLine } from "@hair/contracts";
import { describeOptions } from "@hair/shared";
import { Plate } from "./product-plate";

export function SelectionLine({
  line: { selection, sku },
  heading: Heading = "h3",
  children,
}: {
  line: Pick<CommerceLine, "selection" | "sku">;
  heading?: "h2" | "h3";
  children: React.ReactNode;
}) {
  const options = selection && describeOptions(selection.attributes);
  return (
    <div className="selection-line">
      {selection && (
        <Plate
          name={selection.name}
          texture={selection.attributes.Texture}
          media={selection.thumbnail ?? undefined}
        />
      )}
      <div>
        <Heading>{selection?.name ?? "Item details not recorded"}</Heading>
        {options && <p>{options}</p>}
        <small className="muted">SKU: {sku}</small>
        <p>{children}</p>
      </div>
    </div>
  );
}

/** A compact line for the running order summary: identity, option, quantity and its total. */
export function SummaryLine({
  line: { selection, sku, quantity },
  total,
}: {
  line: Pick<CommerceLine, "selection" | "sku" | "quantity">;
  total: React.ReactNode;
}) {
  const options = selection && describeOptions(selection.attributes);
  return (
    <li className="summary-line">
      {selection && (
        <Plate
          name={selection.name}
          texture={selection.attributes.Texture}
          media={selection.thumbnail ?? undefined}
        />
      )}
      <div>
        <h3>{selection?.name ?? "Item details not recorded"}</h3>
        {options && <p>{options}</p>}
        <small>
          Qty {quantity} · <span>SKU: {sku}</span>
        </small>
      </div>
      <strong>{total}</strong>
    </li>
  );
}
