import { UnauthorizedException } from "@nestjs/common";
import { tokenHash } from "../auth/password";
import type { Tx } from "./db-helpers";

export async function verifiedBuyer(tx: Tx, token: string) {
  if (!/^[\w-]{43}$/.test(token)) throw new UnauthorizedException();
  const session = await tx.customerSession.findFirst({
    where: { tokenHash: tokenHash(token), expiresAt: { gt: new Date() } },
    select: { customer: { select: { id: true, name: true, phone: true } } },
  });
  if (!session) throw new UnauthorizedException();
  return session.customer;
}
