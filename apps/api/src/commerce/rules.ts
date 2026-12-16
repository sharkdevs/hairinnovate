import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const moneyPattern = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;
export function cents(value: string) {
  if (!moneyPattern.test(value)) throw new RangeError("Invalid money");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0"));
}
export function money(value: bigint) {
  if (value < 0n || value > 99999999999999n)
    throw new RangeError("Money outside supported range");
  return `${value / 100n}.${(value % 100n).toString().padStart(2, "0")}`;
}

export function canAdvance(from: string, to: string, method: string) {
  return (
    (from === "PENDING_PAYMENT" && to === "CANCELLED") ||
    (from === "CONFIRMED" && to === "PROCESSING") ||
    (from === "PROCESSING" &&
      to ===
        (method === "PICKUP" ? "READY_FOR_PICKUP" : "READY_FOR_DISPATCH")) ||
    (method === "PICKUP" &&
      from === "READY_FOR_PICKUP" &&
      to === "COMPLETED") ||
    (method === "DELIVERY" &&
      from === "READY_FOR_DISPATCH" &&
      to === "SHIPPED") ||
    (method === "DELIVERY" && from === "SHIPPED" && to === "COMPLETED")
  );
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
export const fingerprint = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");
export const capabilityHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const orderCapability = (cartSecret: string, orderId: string) =>
  createHmac("sha256", cartSecret)
    .update(`order-lookup:${orderId}`)
    .digest("base64url");
export function matchesCapability(
  value: string | undefined,
  hash: string | null,
) {
  return (
    !!value &&
    /^[A-Za-z0-9_-]{43}$/.test(value) &&
    !!hash &&
    /^[a-f0-9]{64}$/.test(hash) &&
    timingSafeEqual(
      Buffer.from(capabilityHash(value), "hex"),
      Buffer.from(hash, "hex"),
    )
  );
}

export interface TestCallback {
  eventId: string;
  orderNumber: string;
  paymentId: string;
  attemptId: string;
  providerReference: string;
  amount: string;
  currency: string;
  status: "SUCCEEDED" | "FAILED";
}
export function signTestCallback(event: TestCallback, secret: string) {
  return createHmac("sha256", secret)
    .update(`offline-test-v1\n${canonical(event)}`)
    .digest("hex");
}
export function validCallbackSignature(
  event: TestCallback,
  signature: string | undefined,
  secret: string,
) {
  return (
    secret.length >= 32 &&
    !!signature &&
    /^[a-f0-9]{64}$/.test(signature) &&
    timingSafeEqual(
      Buffer.from(signTestCallback(event, secret), "hex"),
      Buffer.from(signature, "hex"),
    )
  );
}
