"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, issue, requirePerm, seg, text } from "./api";

function due(f: FormData, k: string) {
  const s = text(f, k, 24);
  return s && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s)
    ? `${s}:00+03:00`
    : undefined;
}
export async function intake(_: Result, f: FormData): Promise<Result> {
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
      accessToken: string;
    }>("admin/service-jobs", "POST", data);
    revalidatePath("/services");
    return {
      message:
        "Intake recorded. Give these receipt details to the customer in person; the private code is shown only here.",
      receipt: [
        { label: "Job number", value: r.jobNumber },
        { label: "Job ID", value: r.id },
        { label: "Private service code", value: r.accessToken, private: true },
      ],
    };
  } catch (e) {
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
  await requirePerm(work ? "services.work" : "services.manage");
  if (work && !["status", "materials", "quality-checks"].includes(op))
    return { error: "That operation is not part of the technician workspace." };
  const g = (k: string) => text(f, k, 1500);
  let data;
  switch (op) {
    case "status":
      data = { status: g("status"), reason: g("reason") || undefined };
      break;
    case "quotes":
      data = {
        scope: g("scope"),
        currency: "KES",
        lines: [
          {
            description: g("description"),
            quantity: Number(g("quantity")),
            unitPrice: g("unitPrice"),
          },
        ],
        deposit: g("deposit") || "0.00",
        dueAt: due(f, "due"),
      };
      break;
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
    return { error: issue(e) };
  }
  redirect(`/${work ? "work" : "services/jobs"}/${seg(id)}`);
}
export async function newServiceType(_: Result, f: FormData): Promise<Result> {
  await requirePerm("services.manage");
  const price = text(f, "price", 18);
  if (price) await requirePerm("prices.edit");
  try {
    await call("admin/service-types", "POST", {
      name: text(f, "name", 100),
      kind: text(f, "kind", 12),
      ...(price ? { indicativePrice: price, currency: "KES" } : {}),
    });
  } catch (e) {
    return { error: issue(e) };
  }
  redirect("/services");
}
