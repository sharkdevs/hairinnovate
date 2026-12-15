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
