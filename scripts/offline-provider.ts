import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { orderNumber } from "../apps/api/src/commerce/input";
import { callbackSecret } from "../apps/api/src/commerce/shared";
import {
  signTestCallback,
  type TestCallback,
} from "../apps/api/src/commerce/rules";
import { assertTestEnvironment } from "./test-environment";

const api = "http://127.0.0.1:4100/api/v1";
// The retained local pilot database and the separate local merchant preview database, both loopback.
const operatorDatabases = new Set(["/hair_local", "/hair_merchant"]);
type Outcome = TestCallback["status"];

function assertLocalOperator(env: NodeJS.ProcessEnv) {
  const uri = env.DATABASE_URL;
  const db = uri && URL.canParse(uri) ? new URL(uri) : null;
  if (
    env.APP_ENV !== "local" ||
    env.NODE_ENV === "production" ||
    (env.API_BASE_URL ?? api) !== api ||
    !db ||
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(db.hostname) ||
    !operatorDatabases.has(db.pathname) ||
    db.search ||
    db.hash
  )
    throw new Error(
      "Operator settlement requires APP_ENV=local, a loopback hair_local or hair_merchant database and the standard loopback pilot API.",
    );
}

export function operatorCommand(env: NodeJS.ProcessEnv, args: string[]) {
  assertLocalOperator(env);
  const [reference, outcome] = args;
  if (
    args.length !== 2 ||
    !reference ||
    !orderNumber.safeParse(reference).success ||
    (outcome !== "succeed" && outcome !== "fail")
  )
    throw new Error(
      "Usage: pnpm payment:simulate <HI-order-reference> <succeed|fail>",
    );
  return {
    reference,
    status:
      outcome === "succeed" ? ("SUCCEEDED" as const) : ("FAILED" as const),
  };
}

// Only the receiving API can post money or stock. The operator reads an existing attempt.
export async function resolveOfflineIntent(
  mode: "local" | "test",
  reference: string,
  status: Outcome,
) {
  if (mode === "local") assertLocalOperator(process.env);
  else assertTestEnvironment(process.env);
  const secret = callbackSecret();
  const db = new PrismaClient();
  try {
    const attempts = await db.paymentAttempt.findMany({
      where: {
        provider: "test",
        status: "PENDING",
        payment: {
          method: "TEST",
          status: "PENDING",
          order: { orderNumber: reference, status: "PENDING_PAYMENT" },
        },
      },
      take: 2,
      select: {
        id: true,
        providerReference: true,
        payment: { select: { id: true, amount: true, currency: true } },
      },
    });
    const [attempt] = attempts;
    if (attempts.length !== 1 || !attempt)
      throw new Error(
        "Expected one pending test intent. Check the order reference and initiate payment from tracking first.",
      );
    const event: TestCallback = {
      eventId: randomUUID(),
      orderNumber: reference,
      status,
      attemptId: attempt.id,
      paymentId: attempt.payment.id,
      providerReference: attempt.providerReference,
      currency: attempt.payment.currency,
      amount: attempt.payment.amount.toFixed(2),
    };
    const response = await fetch(`${api}/webhooks/payments/test`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        "x-test-signature": signTestCallback(event, secret),
      },
      body: JSON.stringify(event),
    });
    if (!response.ok)
      throw new Error(
        `Offline callback was rejected (HTTP ${response.status}). Refresh tracking; do not assume settlement.`,
      );
    const receipt: unknown = await response.json();
    if (
      !receipt ||
      typeof receipt !== "object" ||
      !("received" in receipt) ||
      receipt.received !== true
    )
      throw new Error(
        "No verified callback receipt. Refresh tracking before taking further action.",
      );
  } finally {
    await db.$disconnect();
  }
}
