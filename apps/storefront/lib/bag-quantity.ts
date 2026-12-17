/** Mirrors the cart API's per-option limit (apps/api/src/commerce/input.ts cartItem). */
export const bagQuantityLimit = 1000;

export const units = (n: number) => n.toLocaleString("en-US");

/** Every unit in the cart, including lines that are no longer sold, so the bag badge matches what the cart lists. */
export const cartUnits = (cart: {
  items: { quantity: number }[];
  unavailableItems?: { quantity: number }[];
}) =>
  [...cart.items, ...(cart.unavailableItems ?? [])].reduce(
    (n, i) => n + i.quantity,
    0,
  );

/** A whole number of units from 0 to the bag limit, otherwise null. */
export function parseBagQuantity(raw: string) {
  const s = raw.trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = Number(s);
  return n <= bagQuantityLimit ? n : null;
}

/** The new line total when adding to a bag line. Never clamps: an over-limit total is explained instead. */
export function addedQuantity(
  inBag: number,
  adding: number,
): { quantity: number } | { error: string } {
  const total = inBag + adding;
  if (total <= bagQuantityLimit) return { quantity: total };
  const room = Math.max(0, bagQuantityLimit - inBag);
  return {
    error: room
      ? `Your cart already has ${units(inBag)} of this option. One order can hold up to ${units(bagQuantityLimit)} of an option, so add ${units(room)} or fewer.`
      : `Your cart already has ${units(inBag)} of this option, the most one order can hold. Review your cart to check out or change the quantity.`,
  };
}

/** How a below-minimum trade line can be corrected without reducing, clamping or repricing it. */
export function minimumCorrection(minimum: number, available: number) {
  if (minimum > bagQuantityLimit) return "over-limit" as const;
  return available >= minimum ? ("change" as const) : ("short" as const);
}
