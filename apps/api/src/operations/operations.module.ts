import {
  Body,
  Controller,
  Get,
  Headers,
  Header,
  Inject,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { Actor, bearer, Public, Requires } from "../auth/access";
import type { Staff } from "./db-helpers";
import { JobService } from "./jobs";
import { RelationshipService } from "./relationships";
import { WhatsAppIntakeController } from "./whatsapp-intake.controller";

@Controller()
class PublicServiceController {
  constructor(@Inject(JobService) private readonly jobs: JobService) {}
  @Public() @Get("service-types") types() {
    return this.jobs.types();
  }
  @Public() @Post("service-requests") request(
    @Body() body: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.jobs.request(body, key);
  }

  // These two routes bypass staff authentication only; each requires the job-specific receipt capability.
  @Public()
  @Header("Cache-Control", "private, no-store")
  @Get("service-jobs/:id")
  detail(
    @Param("id") jobId: string,
    @Headers("x-service-token") token?: string,
  ) {
    return this.jobs.privateJob(jobId, token);
  }
  @Public()
  @Header("Cache-Control", "private, no-store")
  @Post("service-jobs/:id/approvals")
  approve(
    @Param("id") jobId: string,
    @Body() body: unknown,
    @Headers("x-service-token") token?: string,
  ) {
    return this.jobs.approve(jobId, token, body);
  }
}

@Requires("services.manage")
@Controller("admin")
class JobController {
  constructor(@Inject(JobService) private readonly jobs: JobService) {}
  @Get("service-types") allTypes(@Query() q: unknown) {
    return this.jobs.allTypes(q);
  }
  @Post("service-types") type(@Actor() a: Staff, @Body() b: unknown) {
    return this.jobs.newType(a, b);
  }
  @Patch("service-types/:id") editType(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.editType(a, k, b);
  }
  @Get("service-requests") requests(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.requests(a, q);
  }
  @Get("service-requests/:id") requestDetail(
    @Actor() a: Staff,
    @Param("id") k: string,
  ) {
    return this.jobs.requestDetail(a, k);
  }
  @Get("service-assignees") assignees(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.assignees(a, q);
  }
  @Header("Cache-Control", "private, no-store")
  @Post("service-jobs")
  intake(
    @Actor() a: Staff,
    @Body() b: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.jobs.intake(a, b, key);
  }
  @Get("service-jobs") list(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.list(a, q);
  }
  @Get("service-jobs/workload") workload(@Actor() a: Staff) {
    return this.jobs.workload(a);
  }
  @Get("service-jobs/:id") detail(@Actor() a: Staff, @Param("id") k: string) {
    return this.jobs.detail(a, k);
  }
  @Patch("service-jobs/:id/status") status(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.change(a, k, b);
  }
  @Post("service-jobs/:id/quotes") quote(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    return this.jobs.quote(a, k, b, key);
  }
  @Post("service-jobs/:id/assignments") assign(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.assign(a, k, b);
  }
  @Post("service-jobs/:id/materials") material(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.material(a, k, b);
  }
  @Post("service-jobs/:id/quality-checks") quality(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.quality(a, k, b);
  }
  @Post("service-jobs/:id/settlements") settle(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.settlement(a, k, b);
  }
  @Post("service-jobs/:id/custody") custody(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.transfer(a, k, b);
  }
  @Post("service-jobs/:id/appointments") appointment(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.addAppointment(a, k, b);
  }
  @Post("service-jobs/:id/handovers") handover(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.handover(a, k, b);
  }
}

@Requires("services.work")
@Controller("admin/work/jobs")
class WorkController {
  constructor(@Inject(JobService) private readonly jobs: JobService) {}
  @Get() list(@Actor() a: Staff, @Query() q: unknown) {
    return this.jobs.list(a, q, true);
  }
  @Get("workload") workload(@Actor() a: Staff) {
    return this.jobs.workload(a, true);
  }
  @Get(":id") detail(@Actor() a: Staff, @Param("id") k: string) {
    return this.jobs.detail(a, k, true);
  }
  @Get(":id/material-options") options(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Query() q: unknown,
  ) {
    return this.jobs.materialOptions(a, k, q);
  }
  @Patch(":id/status") status(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.change(a, k, b, true);
  }
  @Post(":id/materials") material(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.material(a, k, b, true);
  }
  @Post(":id/quality-checks") quality(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.jobs.quality(a, k, b, true);
  }
}

@Requires("customers.manage")
@Controller("admin/customers")
class CustomerController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Get() list(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.customers(a, q);
  }
  @Post() create(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.customer(a, b);
  }
  @Post("link") link(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.linkContact(a, b);
  }
  @Get(":id") profile(@Actor() a: Staff, @Param("id") k: string) {
    return this.crm.profile(a, k);
  }
  @Get(":id/orders") orders(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Query() q: unknown,
  ) {
    return this.crm.customerOrders(a, k, q);
  }
  @Get(":id/jobs") jobs(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Query() q: unknown,
  ) {
    return this.crm.customerJobs(a, k, q);
  }
  @Post(":id/addresses") address(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.crm.address(a, k, b);
  }
  @Post(":id/consents") consent(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.crm.consent(a, k, b);
  }
}

@Requires("trade.manage")
@Controller("admin/trade")
class TradeController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Get("price-lists") lists(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.lists(a, q);
  }
  @Get("base-price-lists") baseLists(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.baseLists(a, q);
  }
  @Requires("trade.manage", "prices.edit")
  @Post("base-price-lists")
  createBase(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.createBaseList(a, b);
  }
  @Post("price-lists") list(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.list(a, b);
  }
  @Get("accounts") accounts(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.accounts(a, q);
  }
  @Post("accounts") account(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.account(a, b);
  }
  @Patch("accounts/:id/status") change(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.crm.setAccount(a, k, b);
  }
  @Get("customers/:customerId/prices/:variantId") price(
    @Actor() a: Staff,
    @Param("customerId") c: string,
    @Param("variantId") v: string,
    @Query("quantity") qty: string,
  ) {
    return this.crm.price(a, c, v, qty);
  }
  @Requires("credit.approve") @Get("credit-policy") credit() {
    return this.crm.credit();
  }
}

@Controller("store/trade")
class BuyerTradeController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Public()
  @Header("Cache-Control", "private, no-store")
  @Get("prices/:variantId")
  price(
    @Req() req: Request,
    @Param("variantId") variantId: string,
    @Query("branchId") branchId: string,
    @Query("quantity") qty: string,
  ) {
    return this.crm.buyerPrice(bearer(req), branchId, variantId, qty);
  }
}

@Requires("communications.manage")
@Controller("admin")
class CommunicationsController {
  constructor(
    @Inject(RelationshipService) private readonly crm: RelationshipService,
  ) {}
  @Get("conversations") list(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.threads(a, q);
  }
  @Post("conversations") open(@Actor() a: Staff, @Body() b: unknown) {
    return this.crm.openThread(a, b);
  }
  @Get("conversation-assignees") assignees(
    @Actor() a: Staff,
    @Query() q: unknown,
  ) {
    return this.crm.assignees(a, q);
  }
  @Get("conversations/:id") detail(@Actor() a: Staff, @Param("id") k: string) {
    return this.crm.conversation(a, k);
  }
  @Get("conversations/:id/messages") messages(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Query() q: unknown,
  ) {
    return this.crm.conversationMessages(a, k, q);
  }
  @Get("conversations/:id/links") links(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Query() q: unknown,
  ) {
    return this.crm.conversationLinks(a, k, q);
  }
  // Order references belong to the customer's profile, so this keeps the profile permission as well.
  @Requires("communications.manage", "customers.manage")
  @Get("conversations/:id/orders")
  customerOrders(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Query() q: unknown,
  ) {
    return this.crm.conversationOrders(a, k, q);
  }
  @Post("conversations/:id/assignments") assign(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.crm.assign(a, k, b);
  }
  @Post("conversations/:id/messages") message(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.crm.message(a, k, b);
  }
  @Post("conversations/:id/orders") link(
    @Actor() a: Staff,
    @Param("id") k: string,
    @Body() b: unknown,
  ) {
    return this.crm.link(a, k, b);
  }
  @Post("notification-templates") template(
    @Actor() a: Staff,
    @Body() b: unknown,
  ) {
    return this.crm.template(a, b);
  }
  @Post("notifications/simulate") simulate(
    @Actor() a: Staff,
    @Body() b: unknown,
  ) {
    return this.crm.notify(a, b);
  }
  @Get("notifications") notices(@Actor() a: Staff, @Query() q: unknown) {
    return this.crm.notices(a, q);
  }
}

@Module({
  controllers: [
    PublicServiceController,
    JobController,
    WorkController,
    CustomerController,
    TradeController,
    BuyerTradeController,
    CommunicationsController,
    WhatsAppIntakeController,
  ],
  providers: [JobService, RelationshipService],
  exports: [JobService, RelationshipService],
})
export class OperationsModule {}
