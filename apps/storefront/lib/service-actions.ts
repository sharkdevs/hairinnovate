"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import {
  api,
  capability,
  forget,
  problem,
  saveCapability,
  segment,
  ShopError,
  text,
} from "./api";
import {
  isRequestKey,
  readServiceRequest,
  serviceSummary,
  type OfferedServices,
  type ServiceRequestState,
} from "./service-request";

export async function requestService(
  previous: ServiceRequestState,
  f: FormData,
): Promise<ServiceRequestState> {
  return { ...(await submitRequest(f)), attempt: (previous.attempt ?? 0) + 1 };
}
async function submitRequest(f: FormData): Promise<ServiceRequestState> {
  const read = (key: string) => f.get(key);
  let offered: OfferedServices;
  try {
    offered = await api<OfferedServices>("service-types");
  } catch {
    return {
      values: readServiceRequest(read).values,
      error:
        "We couldn’t reach the service desk. Your details are still here; nothing has been sent yet. Please try again.",
    };
  }
  const { values, errors, body } = readServiceRequest(read, offered);
  if (!body) return { values, errors, error: serviceSummary };
  // One key per request: corrections and retries reuse it, so a resend cannot duplicate.
  const key = f.get("requestKey");
  if (!isRequestKey(key))
    return {
      values,
      error:
        "This form has expired and nothing has been sent. Refresh the page to start again.",
    };
  try {
    const r = await api<{ reference: string }>(
      "service-requests",
      "POST",
      body,
      {
        "Idempotency-Key": key,
      },
    );
    return { reference: r.reference, nextKey: randomUUID() };
  } catch (e) {
    const status = e instanceof ShopError ? e.status : 503;
    if (status === 409)
      return {
        values,
        conflict: true,
        nextKey: randomUUID(),
        error:
          "An earlier attempt from this form may already have been recorded in the pilot with different details. Ask the pilot operator to check, or use the button below to send these details again as a new test request.",
      };
    if (status === 404)
      return {
        values,
        errors: {
          type: "Choose a service and branch that are offered right now.",
        },
        error: serviceSummary,
      };
    if (status === 400 || status === 422)
      return {
        values,
        error:
          "The service desk didn’t accept these details. Check them and send again; nothing has been sent yet.",
      };
    if (status >= 500)
      return {
        values,
        error:
          "We couldn’t confirm that your request arrived. Your details are still here: send them again unchanged and it won’t create a duplicate.",
      };
    return { values, error: problem(e) };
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
    // The decision is bound to one revision; a newer one means this page is out of date.
    if (e instanceof ShopError && e.status === 409)
      return {
        error:
          "This quote has been revised, so your decision was not recorded. Refresh the page to review the current specification, price and deposit, then decide again.",
      };
    return { error: problem(e) };
  }
  redirect("/services/status");
}
export async function closeJob() {
  await forget("job");
  redirect("/services/status");
}
