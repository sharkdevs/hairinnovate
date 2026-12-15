import { ConflictException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { id, type Tx } from "./db-helpers";

// Inputs have already been normalized by strict object schemas with a fixed key order.
export async function beginCommand(
  tx: Tx,
  scope: string,
  key: string | undefined,
  input: unknown,
) {
  if (key === undefined) return null;
  const identity = { scope, key: id(key) };
  const digest = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  const inserted = await tx.idempotencyKey.createMany({
    data: [{ ...identity, response: { digest } }],
    skipDuplicates: true,
  });
  if (!inserted.count) {
    const row = await tx.idempotencyKey.findUniqueOrThrow({
      where: { scope_key: identity },
    });
    const response = row.response;
    if (
      !response ||
      typeof response !== "object" ||
      Array.isArray(response) ||
      response.digest !== digest ||
      typeof response.recordId !== "string"
    )
      throw new ConflictException(
        "Idempotency key already used with different fields",
      );
    return { previousId: response.recordId };
  }
  return {
    finish: (recordId: string) =>
      tx.idempotencyKey.update({
        where: { scope_key: identity },
        data: { response: { digest, recordId } },
      }),
  };
}
