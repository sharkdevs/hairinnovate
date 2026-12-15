"use server";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import {
  api,
  capability,
  forget,
  problem,
  saveCapability,
  segment,
  text,
} from "./api";

export async function requestService(
  key: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  const name = text(f, "name", 120),
    phone = text(f, "phone", 35),
    serviceTypeId = text(f, "type", 100),
    branchId = text(f, "branch", 100),
    description = text(f, "description", 1500);
  if (!name || !phone || !serviceTypeId || !branchId || !description)
    return {
      error: "Complete the service, branch, description and contact details.",
    };
  const specification = Object.fromEntries(
    ["style", "hairType", "length", "texture", "color", "cap", "lace"]
      .map((k) => [k, text(f, k, 120)])
      .filter(([, v]) => v),
  );
  try {
    const r = await api<{ reference: string }>(
      "service-requests",
      "POST",
      {
        name,
        phone,
        serviceTypeId,
        branchId,
        description,
        ...(Object.keys(specification).length ? { specification } : {}),
      },
      { "Idempotency-Key": key },
    );
    return {
      message: `Request received. Save your reference: ${r.reference}.`,
    };
  } catch (e) {
    return { error: problem(e) };
  }
}
export async function lookupJob(_: Result, f: FormData): Promise<Result> {
  const id = text(f, "id", 100),
    token = text(f, "code", 512);
  if (!id || !token)
    return {
      error: "Enter the job number and private code from your intake receipt.",
    };
  try {
    await api(`service-jobs/${segment(id)}`, "GET", undefined, {
      "X-Service-Token": token,
    });
    await saveCapability("job", id, token);
  } catch (e) {
    return { error: problem(e) };
  }
  redirect("/services/status");
}
export async function reviewQuote(
  quoteId: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  const c = await capability("job"),
    decision = text(f, "decision", 10);
  if (!c || !["APPROVED", "DECLINED"].includes(decision) || !f.has("confirm"))
    return { error: "Choose and confirm your decision first." };
  try {
    await api(
      `service-jobs/${segment(c.id)}/approvals`,
      "POST",
      { quoteId, decision },
      { "X-Service-Token": c.token },
    );
  } catch (e) {
    return { error: problem(e) };
  }
  redirect("/services/status");
}
export async function closeJob() {
  await forget("job");
  redirect("/services/status");
}
