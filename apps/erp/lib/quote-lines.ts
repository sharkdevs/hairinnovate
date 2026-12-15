export const MAX_QUOTE_LINES = 50;
export type QuoteLine = {
  description: string;
  quantity: number;
  unitPrice: string;
};
export type QuoteRow = { description: string; quantity: string; price: string };

const money = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
export function cents(amount: string) {
  if (!money.test(amount)) return null;
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

// Mirrors the API limits so staff get a specific message instead of a generic rejection.
export function parseQuote(
  rows: QuoteRow[],
  deposit: string,
): { lines: QuoteLine[]; total: bigint } | { error: string } {
  const lines: QuoteLine[] = [];
  let total = 0n;
  for (const [index, row] of rows.entries()) {
    const label = `line ${index + 1}`;
    const description = row.description.trim(),
      price = row.price.trim(),
      quantity = row.quantity.trim();
    if (index > 0 && !description && !price) continue;
    if (!description || !price)
      return { error: `Complete the description and price for ${label}.` };
    const units = /^\d{1,5}$/.test(quantity) ? Number(quantity) : 0;
    if (units < 1 || units > 10000)
      return {
        error: `Quantity for ${label} must be a whole number up to 10,000.`,
      };
    const unit = cents(price);
    if (unit === null)
      return {
        error: `Enter the price for ${label} as an amount such as 120.00.`,
      };
    lines.push({ description, quantity: units, unitPrice: price });
    total += unit * BigInt(units);
  }
  if (!lines.length) return { error: "Add at least one quote line." };
  if (lines.length > MAX_QUOTE_LINES)
    return { error: `A quote can have at most ${MAX_QUOTE_LINES} lines.` };
  if (total >= 10n ** 14n) return { error: "The quote total is too large." };
  const agreed = cents(deposit);
  if (agreed === null)
    return { error: "Enter the deposit as an amount such as 500.00." };
  if (agreed > total)
    return { error: "The agreed deposit cannot be more than the quote total." };
  return { lines, total };
}
