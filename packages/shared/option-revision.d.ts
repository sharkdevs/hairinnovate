import type { RetailVariant } from "@hair/contracts";

export function withRevision(
  name: string,
  option: RetailVariant,
): RetailVariant & { revision: string };
