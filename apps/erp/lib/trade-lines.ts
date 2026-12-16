export type TradeLine = {
  variantId: string;
  price: string;
  minimumQuantity: number;
};

const one = (v: FormDataEntryValue) => (typeof v === "string" ? v.trim() : "");

// Each SKU row posts the same three field names, so the rows are read back by position.
export function readTradeLines(f: FormData): TradeLine[] | undefined {
  const variants = f.getAll("variantId").map(one),
    prices = f.getAll("price").map(one),
    minimums = f.getAll("minimum").map(one);
  if (
    !variants.length ||
    variants.length > 100 ||
    variants.length !== prices.length ||
    variants.length !== minimums.length
  )
    return undefined;
  const lines = variants.map((variantId, i) => ({
    variantId,
    price: prices[i]!,
    minimumQuantity: Number(minimums[i]),
  }));
  return lines.every(
    (l) =>
      l.variantId &&
      /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(l.price) &&
      /[1-9]/.test(l.price) &&
      Number.isInteger(l.minimumQuantity) &&
      l.minimumQuantity >= 1 &&
      l.minimumQuantity <= 10000,
  )
    ? lines
    : undefined;
}
