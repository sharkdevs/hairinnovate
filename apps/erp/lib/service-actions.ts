"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, issue, requirePerm, seg, StaffError, text } from "./api";
import { cents, parseQuote } from "./quote-lines";
import {
  handoverSignInChanged,
  sameSignIn,
  settlementSignInChanged,
} from "./sign-in-guard";
import { readSpecification } from "./specification";

function due(f: FormData, k: string) {
  const s = text(f, k, 24);
  return s && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s)
    ? `${s}:00+03:00`
    : undefined;
}
export async function addIntakeCustomer(
  _: Result,
  f: FormData,
): Promise<Result> {
  await requirePerm("services.manage");
  await requirePerm("customers.manage");
  let phone: string;
  try {
    ({ phone } = await call<{ phone: string }>("admin/customers", "POST", {
      name: text(f, "name", 120),
      phone: text(f, "phone", 35),
    }));
  } catch (e) {
    if (e instanceof StaffError && e.status === 409)
      return {
        error:
          "That phone number belongs to a customer who is not linked to this branch yet. Verify them in person on the Customers page, then search again.",
      };
    return { error: issue(e) };
  }
  redirect(`/services/intake?q=${encodeURIComponent(phone)}`);
}
export async function intake(
  key: string,
  previous: Result,
  f: FormData,
): Promise<Result> {
  await requirePerm("services.manage");
  const get = (k: string) => text(f, k, 1500),
    requestId = get("requestId");
  const specification = Object.fromEntries(
    ["style", "hairType", "length", "texture", "color", "cap", "lace"]
      .map((k) => [k, get(k)])
      .filter(([, v]) => v),
  );
  const data = {
    ...(requestId
      ? { requestId, verifiedPhone: text(f, "verifiedPhone", 35) }
      : { customerId: get("customerId"), serviceTypeId: get("serviceTypeId") }),
    itemDescription: get("itemDescription"),
    conditionOnIntake: get("condition"),
    instructions: get("instructions"),
    accessories: get("accessories")
      .split("\n")
      .map((v) => v.trim())
      .filter(Boolean),
    collectorName: get("collector"),
    dueAt: due(f, "due"),
    ...(Object.keys(specification).length ? { specification } : {}),
  };
  try {
    const r = await call<{
      id: string;
      jobNumber: string;
      accessToken?: string;
      repeated?: boolean;
    }>("admin/service-jobs", "POST", data, true, key);
    if (!r.accessToken) {
      // The same form was already recorded (a double click or a retry). The API never repeats the private
      // code, so keep the receipt already on screen rather than replacing it.
      if (previous.receipt) return previous;
      return {
        message: `This intake was already recorded as ${r.jobNumber}. The private code was shown once with the first receipt and cannot be shown again.`,
        receipt: [
          { label: "Job number", value: r.jobNumber },
          { label: "Job ID", value: r.id },
        ],
      };
    }
    // Re-rendering a now-received request here would unmount its one-time
    // receipt. The desk and subsequent visits already fetch with no-store.
    return {
      message:
        "Intake recorded. Give the customer the job number and private code to follow this job. The code is shown only here; the job ID is for staff.",
      receipt: [
        { label: "Job number", value: r.jobNumber },
        { label: "Job ID", value: r.id },
        { label: "Private service code", value: r.accessToken, private: true },
      ],
    };
  } catch (e) {
    if (e instanceof StaffError && e.status === 409)
      return {
        error: requestId
          ? "The verified phone number does not match this request, or the request was already received. Reload the request to check its current state."
          : "This form was already used for a different intake. Reload the page to record another.",
      };
    return { error: issue(e) };
  }
}
type Op =
  | "status"
  | "quotes"
  | "assignments"
  | "materials"
  | "quality-checks"
  | "settlements"
  | "handovers"
  | "custody"
  | "appointments";
export async function updateJob(
  id: string,
  work: boolean,
  op: Op,
  key: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  const u = await requirePerm(work ? "services.work" : "services.manage");
  if (work && !["status", "materials", "quality-checks"].includes(op))
    return { error: "That operation is not part of the technician workspace." };
  if (op === "settlements" && !sameSignIn(f, u))
    return { error: settlementSignInChanged };
  if (op === "handovers" && !sameSignIn(f, u))
    return { error: handoverSignInChanged };
  const g = (k: string) => text(f, k, 1500);
  let data;
  switch (op) {
    case "status":
      data = { status: g("status"), reason: g("reason") || undefined };
      break;
    case "quotes": {
      const column = (k: string, max: number) =>
        f
          .getAll(k)
          .map((v) =>
            typeof v === "string" && v.trim().length <= max ? v.trim() : "",
          );
      const descriptions = column("lineDescription", 300),
        quantities = column("lineQuantity", 8),
        prices = column("linePrice", 18),
        deposit = g("deposit") || "0.00";
      if (!g("scope"))
        return { error: "Describe the work scope the customer is approving." };
      const quote = parseQuote(
        descriptions.map((description, i) => ({
          description,
          quantity: quantities[i] ?? "",
          price: prices[i] ?? "",
        })),
        deposit,
      );
      if ("error" in quote) return { error: quote.error };
      // The specification is sent whole when the form showed it; an absent one keeps the previous revision's.
      const specification = f.has("specified") ? readSpecification(f) : null;
      if (specification && "error" in specification)
        return { error: specification.error };
      const basedOn = /^\d{1,7}$/.test(g("basedOn"))
        ? Number(g("basedOn"))
        : undefined;
      data = {
        scope: g("scope"),
        currency: "KES",
        lines: quote.lines,
        deposit,
        dueAt: due(f, "due"),
        ...(specification ? { specification: specification.value } : {}),
        ...(basedOn !== undefined ? { basedOnRevision: basedOn } : {}),
      };
      break;
    }
    case "assignments":
      data = { userId: g("userId") };
      break;
    case "materials":
      data = {
        variantId: work ? g("pair").split(":")[0] : g("variantId"),
        locationId: work ? g("pair").split(":")[1] : g("locationId"),
        reference: g("reference"),
        quantity: Number(g("quantity")),
      };
      break;
    case "quality-checks":
      data = { passed: g("outcome") === "PASS", notes: g("notes") };
      break;
    case "settlements":
      if (!f.has("confirm")) return { error: "Confirm the test settlement." };
      data = {
        amount: g("amount"),
        reference: g("reference"),
        currency: "KES",
      };
      break;
    case "handovers":
      if (!f.has("confirm"))
        return { error: "Confirm the collector was verified." };
      data = {
        collectorName: g("collector"),
        acknowledgement: g("ack"),
        receiptToken: text(f, "receiptToken", 100),
        verificationMethod: "IN_PERSON",
      };
      break;
    case "appointments":
      data = { startsAt: due(f, "due"), purpose: g("purpose") };
      break;
    case "custody":
      data = { from: g("from"), to: g("to"), reason: g("reason") };
      break;
    default:
      return { error: "Unknown job operation." };
  }
  try {
    await call(
      `${work ? "admin/work/jobs" : "admin/service-jobs"}/${seg(id)}/${op}`,
      op === "status" ? "PATCH" : "POST",
      data,
      true,
      op === "quotes" ? key : undefined,
    );
  } catch (e) {
    if (op === "quotes" && e instanceof StaffError && e.status === 409)
      return {
        error:
          "This job changed after you opened it, for example a newer revision was issued or its stage moved. Reload the job to review the current quote and specification before issuing another.",
      };
    return { error: issue(e) };
  }
  redirect(`/${work ? "work" : "services/jobs"}/${seg(id)}`);
}
export async function newServiceType(_: Result, f: FormData): Promise<Result> {
  await requirePerm("services.manage");
  const price = text(f, "price", 18);
  if (price) await requirePerm("prices.edit");
  let added: { id: string };
  try {
    added = await call<{ id: string }>("admin/service-types", "POST", {
      name: text(f, "name", 100),
      kind: text(f, "kind", 12),
      ...(price ? { indicativePrice: price, currency: "KES" } : {}),
    });
  } catch (e) {
    if (e instanceof StaffError && e.status === 409)
      return { error: "Another service already uses that name." };
    return { error: issue(e) };
  }
  showServiceType(added.id);
}
// The list puts offered services first and then sorts by name, so adding, renaming, retiring or
// reactivating can move a service to another page (even within a name search). Show that exact
// record by its id instead; the page reports its current state rather than restating the action.
function showServiceType(id: string): never {
  revalidatePath("/services/types");
  redirect(`/services/types?${new URLSearchParams({ service: id })}`);
}
export async function editServiceType(
  id: string,
  current: { name: string; price: string | null },
  _: Result,
  f: FormData,
): Promise<Result> {
  await requirePerm("services.manage");
  const name = text(f, "name", 100),
    changes: { name?: string; indicativePrice?: string | null } = {};
  if (!name) return { error: "Enter a service name of up to 100 characters." };
  if (name !== current.name) changes.name = name;
  // The price field is only rendered for staff who may edit prices; blank means no indicative price.
  if (f.has("price")) {
    await requirePerm("prices.edit");
    const price = text(f, "price", 18) || null;
    if (price !== null && cents(price) === null)
      return { error: "Enter the price as an amount such as 1500.00." };
    const before = current.price === null ? null : cents(current.price);
    if ((price === null ? null : cents(price)) !== before)
      changes.indicativePrice = price;
  }
  if (!Object.keys(changes).length) return { message: "No changes to save." };
  let saved: { id: string };
  try {
    saved = await call<{ id: string }>(
      `admin/service-types/${seg(id)}`,
      "PATCH",
      changes,
    );
  } catch (e) {
    if (e instanceof StaffError && e.status === 409)
      return { error: "Another service already uses that name." };
    return { error: issue(e) };
  }
  if (changes.name) showServiceType(saved.id);
  // A price change keeps the service in place, so the confirmation stays with this form.
  revalidatePath("/services/types");
  return { message: "Service saved." };
}
export async function setServiceActive(
  id: string,
  active: boolean,
  _: Result,
): Promise<Result> {
  await requirePerm("services.manage");
  let changed: { id: string };
  try {
    changed = await call<{ id: string }>(
      `admin/service-types/${seg(id)}`,
      "PATCH",
      { active },
    );
  } catch (e) {
    return { error: issue(e) };
  }
  showServiceType(changed.id);
}
