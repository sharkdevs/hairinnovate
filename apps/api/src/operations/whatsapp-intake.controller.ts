import { Body, Controller, Get, Inject, Post } from "@nestjs/common";
import { whatsAppSimulationEnabled } from "@hair/config";
import { Actor, Requires } from "../auth/access";
import { Db } from "../db";
import type { Staff } from "./db-helpers";
import { receiveWhatsAppEnquiry } from "./whatsapp-intake";

@Requires("communications.manage")
@Controller("admin/whatsapp-simulations")
export class WhatsAppIntakeController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get()
  availability() {
    return { enabled: whatsAppSimulationEnabled(process.env.APP_ENV) };
  }

  @Post()
  receive(@Actor() actor: Staff, @Body() raw: unknown) {
    return receiveWhatsAppEnquiry(this.db, actor, raw);
  }
}
