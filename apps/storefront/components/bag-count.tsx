"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  bagUnits,
  publishBagUnits,
  refreshBagUnits,
  subscribeBagUnits,
} from "@/lib/bag-units";

export { publishBagUnits, refreshBagUnits };

export function useBagUnits() {
  return useSyncExternalStore(subscribeBagUnits, bagUnits, () => null);
}

/**
 * Shows the count a cart render just read. A page restored from history may show an older render, so the count is
 * confirmed by the header's single background read rather than trusted alone.
 */
export function BagUnits({ units: rendered }: { units: number }) {
  useEffect(() => {
    publishBagUnits(rendered);
    void refreshBagUnits();
  }, [rendered]);
  return null;
}
