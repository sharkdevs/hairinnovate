export type Specification = Record<string, string>;

// Keys and limits mirror the API's specification schema.
export const SPECIFICATION_FIELDS = [
  { key: "style", label: "Style", max: 120 },
  { key: "hairType", label: "Hair type", max: 120 },
  { key: "length", label: "Length", max: 80 },
  { key: "texture", label: "Texture", max: 80 },
  { key: "color", label: "Colour", max: 80 },
  { key: "cap", label: "Cap preference", max: 120 },
  { key: "lace", label: "Lace preference", max: 120 },
] as const;

const labels: Record<string, string> = Object.fromEntries(
  SPECIFICATION_FIELDS.map((f) => [f.key, f.label]),
);
export const specificationLabel = (key: string) => labels[key] ?? key;

// The database does not keep the order a specification was entered in (jsonb returns shorter keys
// first), so anything shown to people follows the form's field order. Unknown keys come last, by name.
function byFieldOrder(a: string, b: string) {
  const rank = (key: string) => {
    const index = SPECIFICATION_FIELDS.findIndex((f) => f.key === key);
    return index < 0 ? SPECIFICATION_FIELDS.length : index;
  };
  return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
}

// Readable rows in a fixed order, so a revision and its predecessor line up.
export function specificationRows(spec: Specification | null | undefined) {
  return Object.entries(spec ?? {})
    .filter(([, v]) => v)
    .sort(([a], [b]) => byFieldOrder(a, b))
    .map(([key, value]) => ({ key, label: specificationLabel(key), value }));
}

// Labels of every preference that was added, revised or removed, in the same order as the rows.
export function changedSpecification(
  now: Specification | null | undefined,
  before: Specification | null | undefined,
) {
  const keys = new Set([
    ...Object.keys(now ?? {}),
    ...Object.keys(before ?? {}),
  ]);
  return [...keys]
    .filter((key) => (now?.[key] ?? "") !== (before?.[key] ?? ""))
    .sort(byFieldOrder)
    .map(specificationLabel);
}

// Every field is sent, so a blank field removes that preference and an untouched one is kept as shown.
export function readSpecification(
  f: FormData,
): { value: Specification } | { error: string } {
  const value: Specification = {};
  for (const { key, label, max } of SPECIFICATION_FIELDS) {
    const raw = f.get(key);
    const entry = typeof raw === "string" ? raw.trim() : "";
    if (entry.length > max)
      return { error: `${label} can be at most ${max} characters.` };
    if (entry) value[key] = entry;
  }
  return { value };
}
