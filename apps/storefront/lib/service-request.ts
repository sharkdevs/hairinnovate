import { canonicalPhone } from "@hair/shared";

// Labels and limits mirror the public service-request API.
export const preferenceFields = [
  ["style", "Style", 120],
  ["hairType", "Hair type", 120],
  ["length", "Length", 80],
  ["texture", "Texture", 80],
  ["color", "Colour", 80],
  ["cap", "Cap preference", 120],
  ["lace", "Lace preference", 120],
] as const;
export type PreferenceKey = (typeof preferenceFields)[number][0];
export type ServiceValueKey =
  "type" | "branch" | "description" | PreferenceKey | "name" | "phone";
export type ServiceField = ServiceValueKey | "preferences";
export type ServiceValues = Partial<Record<ServiceValueKey, string>>;
export type ServiceErrors = Partial<Record<ServiceField, string>>;
export type ServiceRequestState = {
  values?: ServiceValues;
  errors?: ServiceErrors;
  error?: string;
  reference?: string;
  // Issued by the server; used only when the shopper deliberately starts another request.
  nextKey?: string;
  conflict?: boolean;
  // Remounts the fields per result so selects also show the returned values.
  attempt?: number;
};
export type OfferedServices = {
  items: { id: string; kind: string }[];
  branches: { id: string }[];
};
export type ServiceRequestBody = {
  name: string;
  phone: string;
  serviceTypeId: string;
  branchId: string;
  description: string;
  specification?: Partial<Record<PreferenceKey, string>>;
};

export const customKinds: readonly string[] = ["CUSTOM", "CUSTOM_WIG"];
export const serviceFieldOrder: ServiceField[] = [
  "type",
  "branch",
  "description",
  "preferences",
  ...preferenceFields.map(([key]) => key),
  "name",
  "phone",
];
const valueKeys: ServiceValueKey[] = serviceFieldOrder.filter(
  (k): k is ServiceValueKey => k !== "preferences",
);
const requestKey =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isRequestKey = (value: unknown): value is string =>
  typeof value === "string" && requestKey.test(value);
export const serviceSummary =
  "Check the highlighted details. Nothing has been sent yet.";

export function readServiceRequest(
  read: (key: string) => unknown,
  offered?: OfferedServices,
) {
  const values: ServiceValues = {};
  for (const key of valueKeys) {
    const raw = read(key);
    values[key] = typeof raw === "string" ? raw.slice(0, 4000) : "";
  }
  const v = (key: ServiceValueKey) => values[key]!.trim();
  const errors: ServiceErrors = {};
  const type = offered?.items.find((i) => i.id === v("type"));
  if (!v("type")) errors.type = "Choose a service.";
  else if (offered && !type)
    errors.type = "That service is no longer offered. Choose another service.";
  if (!v("branch")) errors.branch = "Choose a branch.";
  else if (offered && !offered.branches.some((b) => b.id === v("branch")))
    errors.branch =
      "That branch isn’t taking requests right now. Choose another branch.";
  if (!v("description")) errors.description = "Describe what you have in mind.";
  else if (v("description").length > 1500)
    errors.description = "Keep the description to 1,500 characters or fewer.";
  const specification: Partial<Record<PreferenceKey, string>> = {};
  for (const [key, label, max] of preferenceFields) {
    if (v(key).length > max)
      errors[key] =
        `Keep ${label.toLowerCase()} to ${max} characters or fewer.`;
    else if (v(key)) specification[key] = v(key);
  }
  const preferenceError = preferenceFields.some(([key]) => errors[key]);
  if (
    type &&
    customKinds.includes(type.kind) &&
    !preferenceError &&
    !Object.keys(specification).length
  )
    errors.preferences =
      "For a custom wig, describe at least one preference, such as style, length or texture.";
  if (!v("name")) errors.name = "Enter your full name.";
  else if (v("name").length > 120)
    errors.name = "Keep your name to 120 characters or fewer.";
  const phone = v("phone").length <= 35 ? canonicalPhone(v("phone")) : null;
  if (!v("phone"))
    errors.phone =
      "Enter a fictional phone number. Staff match it to your test request at intake.";
  else if (!phone)
    errors.phone =
      "Enter a valid Kenyan mobile number, like 0712 345 678 or +254 712 345 678.";
  const body: ServiceRequestBody | undefined =
    Object.keys(errors).length || !phone
      ? undefined
      : {
          name: v("name"),
          phone,
          serviceTypeId: v("type"),
          branchId: v("branch"),
          description: v("description"),
          ...(Object.keys(specification).length ? { specification } : {}),
        };
  return { values, errors, body };
}
