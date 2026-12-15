import { BadRequestException, NotFoundException } from "@nestjs/common";
import { whatsAppSimulationEnabled } from "@hair/config";
import type {
  SimulatedWhatsAppEnquiry,
  WhatsAppIntakeReceipt,
} from "@hair/contracts";
import { canonicalPhone } from "@hair/shared";
import { simulatedWhatsAppEnquiry } from "@hair/validation";
import type { Db } from "../db";
import { branch, matchContact, type Staff } from "./db-helpers";
import { beginCommand } from "./idempotency";
import { parse } from "./input";

function simulatedEvent(raw: unknown): SimulatedWhatsAppEnquiry {
  if (!whatsAppSimulationEnabled(process.env.APP_ENV))
    throw new NotFoundException("WhatsApp simulation is disabled");
  const input = parse(simulatedWhatsAppEnquiry, raw);
  const phone = canonicalPhone(input.phone);
  if (!phone) throw new BadRequestException("Enter a valid test phone number");
  return { ...input, phone };
}

export async function receiveWhatsAppEnquiry(
  db: Db,
  actor: Staff,
  raw: unknown,
): Promise<WhatsAppIntakeReceipt> {
  const { eventId, phone, text } = simulatedEvent(raw);
  const branchId = branch(actor);
  const channel = "WHATSAPP_MANUAL";
  const kind = "SIMULATED_WHATSAPP_INBOUND";
  return db.$transaction(async (tx) => {
    // A delivery belongs to the simulator, not the particular operator retrying it.
    const command = await beginCommand(
      tx,
      "whatsapp.simulated-inbound",
      eventId,
      {
        branchId,
        phone,
        text,
      },
    );
    if (!command) throw new BadRequestException("An event ID is required");
    const select = { id: true, conversationId: true } as const;
    if (command.previousId !== undefined) {
      const saved = await tx.conversationMessage.findFirstOrThrow({
        where: {
          id: command.previousId,
          kind,
          conversation: {
            branchId,
            channel,
            customer: { phone, branches: { some: { branchId } } },
          },
        },
        select,
      });
      return { conversationId: saved.conversationId, messageId: saved.id };
    }
    const customer = await matchContact(
      tx,
      branchId,
      { phone, name: `Simulated contact ${phone.slice(-4)}` },
      { actor, source: "CONVERSATION" },
    );
    const key = { branchId, customerId: customer.id, channel };
    await tx.conversation.createMany({ data: [key], skipDuplicates: true });
    const message = await tx.conversationMessage.create({
      data: {
        text,
        kind,
        actor: { connect: { id: actor.id } },
        conversation: { connect: { branchId_customerId_channel: key } },
      },
      select,
    });
    await tx.auditEvent.create({
      data: {
        actorId: actor.id,
        action: "conversation.whatsapp-simulated",
        entityType: "ConversationMessage",
        entityId: message.id,
      },
    });
    await command.finish(message.id);
    return { conversationId: message.conversationId, messageId: message.id };
  });
}
