import { buyerSettingsEnabled } from "@hair/config";
import type { BuyerSettings, MarketingChannel } from "@hair/contracts/account";
import { verifiedBuyer } from "../operations/buyer";
import { lockCustomer } from "../operations/notifications";
import { buyerChange, read } from "./input";
import { fingerprint } from "./rules";
import { conflict, missing, once, type Tx } from "./shared";

type Buyer = Awaited<ReturnType<typeof verifiedBuyer>>;

async function settings(tx: Tx, buyer: Buyer): Promise<BuyerSettings> {
  const latest = (channel: MarketingChannel) =>
    tx.customerConsent.findFirst({
      where: { customerId: buyer.id, purpose: "MARKETING", channel },
      orderBy: { sequence: "desc" },
      select: { id: true, granted: true },
    });
  const [sms, whatsapp, email] = await Promise.all([
    latest("SMS"),
    latest("WHATSAPP"),
    latest("EMAIL"),
  ]);
  return {
    name: buyer.name,
    phone: buyer.phone,
    // Bind the actual decisions, not just their booleans: a withdrawal followed
    // by a new grant must still invalidate an old screen.
    version: fingerprint({ buyer, sms, whatsapp, email }),
    marketing: {
      SMS: sms?.granted ?? null,
      WHATSAPP: whatsapp?.granted ?? null,
      EMAIL: email?.granted ?? null,
    },
  };
}

export async function buyerSettings(tx: Tx, token: string) {
  if (!buyerSettingsEnabled(process.env)) throw missing();
  return settings(tx, await verifiedBuyer(tx, token));
}

export async function changeBuyerSettings(
  tx: Tx,
  token: string,
  key: string | undefined,
  body: unknown,
) {
  if (!buyerSettingsEnabled(process.env)) throw missing();
  const { id } = await verifiedBuyer(tx, token);
  const change = read(buyerChange, body);
  await lockCustomer(tx, id);
  const current = await verifiedBuyer(tx, token);
  return once(tx, `buyer-settings:${id}`, key, change, async () => {
    const before = await settings(tx, current);
    if (change.version !== before.version)
      throw conflict("Review the latest account details");
    if ("name" in change) {
      if (change.name !== current.name) {
        await tx.customer.update({
          where: { id },
          data: { name: change.name },
          select: { id: true },
        });
        await tx.auditEvent.create({
          data: {
            action: "customer.name-corrected",
            entityType: "Customer",
            entityId: id,
            details: { buyerId: id },
          },
        });
      }
    } else if (before.marketing[change.channel] !== change.granted) {
      await tx.customerConsent.create({
        data: {
          customerId: id,
          buyerActorId: id,
          purpose: "MARKETING",
          channel: change.channel,
          granted: change.granted,
          evidence:
            "Explicit signed-in customer choice in synthetic pilot account settings",
        },
      });
    }
    return { recorded: true };
  });
}
