import {
  applyDecorators,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { z } from "zod";
import * as dto from "./input";
import type { Request } from "express";
import { Actor, bearer, Public, Requires } from "../auth/access";
import { CommerceService } from "./commerce.service";
import {
  PaymentReviewController,
  PaymentReviewService,
} from "./payment-review";
import type { Staff } from "./shared";

const CartSecret = () => Headers("x-cart-token");
const OrderSecret = () => Headers("x-order-token");
const CommandKey = () => Headers("idempotency-key");
const PrivateResponse = () => Header("Cache-Control", "private, no-store");
function Input(schema: z.ZodType) {
  return ApiBody({
    schema: z.toJSONSchema(schema, {
      io: "input",
      target: "openapi-3.0",
    }) as SchemaObject,
  });
}
// Query filters are documented from the validator that parses them, so the contract cannot drift.
function Filters(schema: z.ZodObject, descriptions: Record<string, string>) {
  const { properties = {}, required = [] } = z.toJSONSchema(schema, {
    io: "input",
    target: "openapi-3.0",
  }) as SchemaObject;
  return applyDecorators(
    ...Object.entries(properties).map(([name, property]) =>
      ApiQuery({
        name,
        required: required.includes(name),
        description: descriptions[name],
        schema: property,
      }),
    ),
  );
}
const RequiresCart = () => ApiHeader({ name: "X-Cart-Token", required: true });
const RequiresLookup = () =>
  ApiHeader({ name: "X-Order-Token", required: true });
const Idempotent = () =>
  ApiHeader({
    name: "Idempotency-Key",
    required: true,
    description:
      "A fresh UUID per logical command; reuse only for an identical retry.",
  });

@ApiTags("Commerce")
@Controller()
export class CommerceController {
  constructor(
    @Inject(CommerceService) private readonly commerce: CommerceService,
  ) {}

  @Public()
  @Post("carts")
  @Input(dto.empty)
  @PrivateResponse()
  createCart(@Body() body: unknown) {
    return this.commerce.createCart(body);
  }

  @Public()
  @Get("carts/:id")
  @RequiresCart()
  @PrivateResponse()
  cart(@Param("id") id: string, @CartSecret() token?: string) {
    return this.commerce.cart(id, token);
  }

  @Public()
  @ApiBearerAuth()
  @Get("carts/:id/trade")
  @RequiresCart()
  @PrivateResponse()
  tradeCart(
    @Param("id") id: string,
    @CartSecret() token: string,
    @Req() req: Request,
  ) {
    return this.commerce.tradeCart(id, token, bearer(req));
  }

  @Public()
  @Post("carts/:id/items")
  @Input(dto.cartItem)
  @RequiresCart()
  @PrivateResponse()
  item(
    @Param("id") id: string,
    @CartSecret() token: string,
    @Body() body: unknown,
  ) {
    return this.commerce.setItem(id, token, body);
  }

  @Public()
  @Post("checkout")
  @Input(dto.checkout)
  @RequiresCart()
  @Idempotent()
  @PrivateResponse()
  checkout(
    @CartSecret() token: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.checkout(token, key, body);
  }

  @Public()
  @ApiBearerAuth()
  @Post("checkout/trade")
  @Input(dto.tradeCheckout)
  @RequiresCart()
  @Idempotent()
  @PrivateResponse()
  trade(
    @Req() req: Request,
    @CartSecret() token: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.checkoutTrade(token, bearer(req), key, body);
  }

  @Public()
  @Get("orders/:number")
  @RequiresLookup()
  @PrivateResponse()
  lookup(@Param("number") number: string, @OrderSecret() token: string) {
    return this.commerce.lookup(number, token);
  }

  @Public()
  @Post("payments/initiate")
  @Input(dto.initiation)
  @RequiresLookup()
  @Idempotent()
  @PrivateResponse()
  initiate(
    @OrderSecret() token: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.initiate(token, key, body);
  }

  @Public()
  @Post("webhooks/payments/:provider")
  @Input(dto.callback)
  @ApiHeader({
    name: "X-Test-Signature",
    required: true,
    description: "Offline provider signature; never exposed to a browser.",
  })
  @HttpCode(200)
  callback(
    @Param("provider") provider: string,
    @Headers("x-test-signature") signature: string,
    @Body() body: unknown,
  ) {
    return this.commerce.callback(provider, signature, body);
  }

  @Requires("sales.create", "catalogue.read", "inventory.read")
  @ApiBearerAuth()
  @Post("pos/quotes")
  @HttpCode(200)
  @Input(dto.saleQuote)
  @PrivateResponse()
  quote(@Actor() a: Staff, @Body() body: unknown) {
    return this.commerce.posQuote(a, body);
  }

  @Requires("sales.create", "catalogue.read", "inventory.read")
  @ApiBearerAuth()
  @Post("pos/sales")
  @Input(dto.sale)
  @Idempotent()
  @PrivateResponse()
  sale(@Actor() a: Staff, @CommandKey() key: string, @Body() body: unknown) {
    return this.commerce.pos(a, key, body);
  }

  @Requires("sales.create")
  @ApiBearerAuth()
  @Post("pos/sales/:id/tenders")
  @Input(dto.tender)
  @Idempotent()
  @PrivateResponse()
  tender(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.tender(a, id, key, body);
  }

  @Requires("orders.read")
  @ApiBearerAuth()
  @Get("admin/orders")
  @Filters(dto.list, {
    reference: "Full order or receipt reference in the staff member’s branch.",
    status: "Only orders currently in this status.",
    offset: "Orders to skip, newest first.",
    limit: "Maximum orders to return.",
  })
  @PrivateResponse()
  list(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.list(a, q);
  }

  @Requires("orders.read")
  @ApiBearerAuth()
  @Get("admin/orders/:id")
  @PrivateResponse()
  detail(@Actor() a: Staff, @Param("id") id: string) {
    return this.commerce.detail(a, id);
  }

  @Requires("orders.read")
  @ApiBearerAuth()
  @Get("admin/orders/:id/receipt")
  @PrivateResponse()
  receipt(@Actor() a: Staff, @Param("id") id: string) {
    return this.commerce.receipt(a, id);
  }

  @Requires("orders.manage")
  @ApiBearerAuth()
  @Patch("admin/orders/:id/status")
  @Input(dto.advance)
  @Idempotent()
  @PrivateResponse()
  advance(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.advance(a, id, key, body);
  }

  @Requires("orders.manage")
  @ApiBearerAuth()
  @Post("admin/payments/:id/refunds")
  @Input(dto.refund)
  @Idempotent()
  @PrivateResponse()
  requestRefund(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.requestRefund(a, id, key, body);
  }

  @Requires("payments.refund")
  @ApiBearerAuth()
  @Patch("admin/refunds/:id")
  @Input(dto.decision)
  @Idempotent()
  @PrivateResponse()
  decideRefund(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.decideRefund(a, id, key, body);
  }

  @Requires("reports.read")
  @ApiBearerAuth()
  @Get("admin/reports/sales")
  @PrivateResponse()
  report(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.report(a, q);
  }

  @Requires("reports.read", "cost.read")
  @ApiBearerAuth()
  @Get("admin/reports/sales/margin")
  @PrivateResponse()
  margin(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.report(a, q, true);
  }

  @Requires("reports.read")
  @ApiBearerAuth()
  @Get("admin/reports/overview")
  @PrivateResponse()
  overview(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.overview(a, q);
  }

  @Requires("reports.read")
  @ApiBearerAuth()
  @Get("admin/reports/sales.csv")
  @PrivateResponse()
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="sales.csv"')
  csv(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.csv(a, q);
  }
}

@Module({
  providers: [CommerceService, PaymentReviewService],
  controllers: [CommerceController, PaymentReviewController],
  exports: [CommerceService],
})
export class CommerceModule {}
