"use client";

import { Icon } from "@/components/sales-ui";

export function PrintCollectionReceipt() {
  return (
    <button className="button" type="button" onClick={() => window.print()}>
      <Icon name="printer" size={17} />
      Print receipt
    </button>
  );
}
