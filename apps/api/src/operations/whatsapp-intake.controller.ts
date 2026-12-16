import { Body, Controller, Get, Inject, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { whatsAppSimulationEnabled } from "@hair/config";
import { simulatedWhatsAppEnquiry } from "@hair/validation";
import { Actor, Requires } from "../auth/access";
import { Db } from "../db";
import { Endpoint, objectOf, uuidSchema } from "../openapi";
import type { Staff } from "./db-helpers";
import { receiveWhatsAppEnquiry } from "./whatsapp-intake";

@ApiTags("WhatsApp")
@Requires("communications.manage")
@Controller("admin/whatsapp-simulations")
export class WhatsAppIntakeController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Endpoint("Check whether WhatsApp simulation is enabled", {
    description:
      "Reports whether this environment allows simulated inbound WhatsApp enquiries. They are enabled only where `APP_ENV` is `local` or `test`; the simulation endpoint answers 404 everywhere else. No WhatsApp provider is connected, so the screens that offer the simulator should check this first.",
    response: objectOf({
      enabled: {
        type: "boolean",
        description:
          "True when simulated enquiries can be posted in this environment.",
      },
    }),
  })
  @Get()
  availability() {
    return { enabled: whatsAppSimulationEnabled(process.env.APP_ENV) };
  }

  @Endpoint("Simulate an inbound WhatsApp enquiry", {
    description:
      "Simulated inbound WhatsApp webhook, triggered by an authorised staff member in place of the provider. It exists only for the offline pilot, where no live WhatsApp provider is connected, and it is not called by Meta or any other provider and uses no signature. The enquiry is filed as an inbound message in the WhatsApp conversation of the contact with that phone number in the caller's branch: the contact is created (named `Simulated contact` plus the last four digits) if the number is new, and the one WhatsApp conversation per contact is reused. Nothing is sent to WhatsApp. Idempotent per `eventId`: repeating an event with the same phone and text returns the original conversation and message instead of filing it again, and reusing the id with different content is rejected. Answers 404 outside environments where simulation is enabled (see the availability endpoint).",
    body: simulatedWhatsAppEnquiry,
    bodyDescription:
      "`eventId` stands in for the provider's message id and makes the call idempotent. `phone` must be a valid Kenyan or international number and is stored in canonical form, e.g. `+254700000001`. `text` is the message body.",
    response: objectOf({
      conversationId: {
        ...uuidSchema,
        description: "The WhatsApp conversation the enquiry was filed in.",
      },
      messageId: {
        ...uuidSchema,
        description: "The message that holds the simulated enquiry.",
      },
    }),
    ok: "The enquiry was filed (or this is a replay of an earlier identical event).",
    errors: [
      [400, "The body is invalid or the phone number cannot be recognised."],
      [404, "WhatsApp simulation is disabled in this environment."],
      [
        409,
        "The event id was already used with a different phone or text, or the number belongs to an existing contact who is not yet linked to this branch and needs verification.",
      ],
    ],
  })
  @Post()
  receive(@Actor() actor: Staff, @Body() raw: unknown) {
    return receiveWhatsAppEnquiry(this.db, actor, raw);
  }
}
