/** A length option value in whole or half inches, such as "16 in"; anything else is not compared. */
export function inches(value: unknown) {
  if (typeof value !== "string") return undefined;
  const match = value
    .trim()
    .match(/^(\d{1,2}(?:\.5)?)\s*(?:in|inch|inches|"|″)$/i);
  const n = match ? Number(match[1]) : NaN;
  return n >= 6 && n <= 40 ? n : undefined;
}

/**
 * Display order only: shortest length first when options are measured in inches. Ties and
 * unmeasured options keep the API's order, which stays authoritative everywhere else.
 */
export function byLength<T extends { attributes: Record<string, string> }>(
  options: readonly T[],
): T[] {
  const measured = options.filter((o) => inches(o.attributes.Length) != null);
  if (measured.length < 2) return [...options];
  return options
    .map((option, index) => ({
      option,
      index,
      length: inches(option.attributes.Length) ?? Infinity,
    }))
    .sort((a, b) => a.length - b.length || a.index - b.index)
    .map(({ option }) => option);
}
