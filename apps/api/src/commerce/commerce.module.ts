import {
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
import { ApiTags } from "@nestjs/swagger";
import * as dto from "./input";
import type { Request } from "express";
import { Actor, bearer, Public, Requires } from "../auth/access";
import {
  cartToken,
  Endpoint,
  type ErrorStatus,
  idempotencyKey,
  orderToken,
  uuidParam,
} from "../openapi";
import { CommerceService } from "./commerce.service";
import * as docs from "./docs";
import {
  PaymentReviewController,
  PaymentReviewService,
} from "./payment-review";
import type { Staff } from "./shared";

const CartSecret = () => Headers("x-cart-token");
const OrderSecret = () => Headers("x-order-token");
const CommandKey = () => Headers("idempotency-key");
const PrivateResponse = () => Header("Cache-Control", "private, no-store");
const offlineOnly: ErrorStatus = [
  503,
  "Settlement is only enabled in an explicit offline development or test environment, or the offline payment adapter is not configured.",
];
const badKey: ErrorStatus = [
  400,
  "The request is invalid, or the Idempotency-Key header is missing or not a UUID.",
];
const cartParam = uuidParam("Cart id returned when the cart was created.");
const orderParam = uuidParam("Order id.");
const unknownCart: ErrorStatus = [
  404,
  "No cart with this id, or the cart token does not match.",
];
const unknownOrder: ErrorStatus = [
  404,
  "No such order in the caller's branch.",
];

@ApiTags("Commerce")
@Controller()
export class CommerceController {
  constructor(
    @Inject(CommerceService) private readonly commerce: CommerceService,
  ) {}

  @Endpoint("Create a cart", {
    description:
      "Starts an empty storefront cart. The response holds the only copy of the cart token; keep it and send it as `X-Cart-Token` on every later cart call.",
    body: dto.empty,
    response: docs.cartCreated,
    errors: [400],
  })
  @Public()
  @Post("carts")
  @PrivateResponse()
  createCart(@Body() body: unknown) {
    return this.commerce.createCart(body);
  }

  @Endpoint("Show a cart", {
    description:
      "Priced lines, advisory stock, whether the cart has already been checked out, and the pickup and delivery options with the review key checkout must repeat.",
    params: { id: cartParam },
    headers: [cartToken],
    response: docs.cartView,
    errors: [[400, "The cart id is malformed."], unknownCart],
  })
  @Public()
  @Get("carts/:id")
  @PrivateResponse()
  cart(@Param("id") id: string, @CartSecret() token?: string) {
    return this.commerce.cart(id, token);
  }

  @Endpoint("Count the pieces in a cart", {
    description:
      "The cart's piece count for a header badge, read without pricing lines, reading stock or building checkout options. Matches the plain cart view: every line's quantity, including lines no longer available.",
    params: { id: cartParam },
    headers: [cartToken],
    response: docs.cartUnits,
    errors: [[400, "The cart id is malformed."], unknownCart],
  })
  @Public()
  @Get("carts/:id/units")
  @PrivateResponse()
  cartUnits(@Param("id") id: string, @CartSecret() token?: string) {
    return this.commerce.cartUnits(id, token);
  }
  @Endpoint("Show a cart with trade prices", {
    description:
      "Same as the plain cart view, but lines are priced from the signed-in trade buyer's account terms. Lines the terms do not allow are listed in `tradeIssues` instead of failing the whole view.",
    params: { id: cartParam },
    headers: [cartToken],
    auth: "customer",
    response: docs.cartView,
    errors: [
      [400, "The cart id is malformed."],
      [401, "The customer bearer token is missing, malformed or expired."],
      unknownCart,
    ],
  })
  @Public()
  @Get("carts/:id/trade")
  @PrivateResponse()
  tradeCart(
    @Param("id") id: string,
    @CartSecret() token: string,
    @Req() req: Request,
  ) {
    return this.commerce.tradeCart(id, token, bearer(req));
  }

  @Endpoint("Set a cart line quantity", {
    description:
      "Adds an item, changes its quantity, or removes it with quantity 0. The variant must be a sellable option priced in KES. A cart holds at most 50 lines and cannot change after checkout. Returns the whole cart.",
    params: { id: cartParam },
    headers: [cartToken],
    body: dto.cartItem,
    response: docs.cartSetItem,
    ok: "The cart after the change.",
    errors: [
      [400, "The cart id or the line is invalid."],
      unknownCart,
      [
        409,
        "The item is no longer available, the line limit was reached, or the cart was already checked out.",
      ],
    ],
  })
  @Public()
  @Post("carts/:id/items")
  @PrivateResponse()
  item(
    @Param("id") id: string,
    @CartSecret() token: string,
    @Body() body: unknown,
  ) {
    return this.commerce.setItem(id, token, body);
  }

  @Endpoint("Add units to a cart line", {
    description:
      "Adds `quantity` units of an option to the cart, on top of any units already in it, under the cart's lock, so two additions at once both count. The variant must be a sellable option priced in KES. A line holds at most 1,000 units, a cart at most 50 lines, and a checked-out cart cannot change. Returns the whole cart.",
    params: { id: cartParam },
    headers: [cartToken],
    body: dto.cartAddition,
    response: docs.cartSetItem,
    ok: "The cart after the addition.",
    errors: [
      [400, "The cart id or the line is invalid."],
      unknownCart,
      [
        409,
        "The item is no longer available, the line or quantity limit would be exceeded, or the cart was already checked out.",
      ],
    ],
  })
  @Public()
  @Post("carts/:id/items/add")
  @PrivateResponse()
  addItem(
    @Param("id") id: string,
    @CartSecret() token: string,
    @Body() body: unknown,
  ) {
    return this.commerce.addItem(id, token, body);
  }

  @Endpoint("Change a cart line's option", {
    description:
      "Moves a line to another sellable option of the same product, such as a different length, keeping its units. `quantity` must be the line's current quantity, so an edit made elsewhere since the cart was shown is reported rather than overwritten. If the cart already has the new option, the units are combined into that line. Returns the whole cart.",
    params: { id: cartParam },
    headers: [cartToken],
    body: dto.cartOptionChange,
    response: docs.cartSetItem,
    ok: "The cart after the change.",
    errors: [
      [400, "The cart id or the change is invalid."],
      unknownCart,
      [
        409,
        "The line changed or is no longer in the cart, the new option is not a sellable option of the same product, the pilot location lacks stock for the whole moved quantity, the combined line would exceed 1,000 units, or the cart was already checked out. Nothing is changed.",
      ],
    ],
  })
  @Public()
  @Post("carts/:id/items/change")
  @PrivateResponse()
  changeOption(
    @Param("id") id: string,
    @CartSecret() token: string,
    @Body() body: unknown,
  ) {
    return this.commerce.changeOption(id, token, body);
  }

  @Endpoint("Place an order from a cart", {
    description:
      "Turns the cart into a pending-payment order and reserves stock for a short hold (default 15 minutes). `reviewKey` must be the `review.<method>.key` from the current cart view, so a price, stock or fee change is never accepted silently. Retrying with the same `Idempotency-Key` and payload returns the original order, including its `lookupToken`. Pay for the order with `POST /payments/initiate`.",
    headers: [cartToken, idempotencyKey()],
    body: dto.checkout,
    response: docs.checkoutPlaced,
    ok: "The order, with the secret `lookupToken` for looking it up and paying.",
    errors: [
      badKey,
      unknownCart,
      [
        409,
        "The review key is stale, an item is unavailable or out of stock, the cart was already checked out, or the Idempotency-Key was used with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Public()
  @Post("checkout")
  @PrivateResponse()
  checkout(
    @CartSecret() token: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.checkout(token, key, body);
  }

  @Endpoint("Place a trade order from a cart", {
    description:
      "Like `POST /checkout`, but for a signed-in trade buyer: lines are priced from the buyer's account terms and the contact details come from the buyer's account, so no `customer` is sent.",
    headers: [cartToken, idempotencyKey()],
    body: dto.tradeCheckout,
    auth: "customer",
    response: docs.checkoutPlaced,
    ok: "The trade order, with the secret `lookupToken`.",
    errors: [
      badKey,
      [401, "The customer bearer token is missing, malformed or expired."],
      unknownCart,
      [
        409,
        "The review key is stale, an item or trade price is unavailable, the cart was already checked out, or the Idempotency-Key was used with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Public()
  @Post("checkout/trade")
  @PrivateResponse()
  trade(
    @Req() req: Request,
    @CartSecret() token: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.checkoutTrade(token, bearer(req), key, body);
  }

  @Endpoint("Review your signed-in contact details", {
    description:
      "Use the current accountKey when checking out at retail prices. No account identifier is accepted as proof of ownership.",
    auth: "customer",
    response: docs.account,
    errors: [401],
  })
  @Public()
  @Get("store/account")
  @PrivateResponse()
  account(@Req() req: Request) {
    return this.commerce.account(bearer(req));
  }

  @Endpoint("Review your pilot account settings", {
    description:
      "Synthetic pilot only. Shows the latest recorded MARKETING choice for each channel, whether recorded by staff or by this buyer. No choice is not a grant.",
    auth: "customer",
    response: docs.buyerSettings,
    errors: [401, [404, "Self-service is disabled."]],
  })
  @Public()
  @Get("store/account/settings")
  @PrivateResponse()
  settings(@Req() req: Request) {
    return this.commerce.settings(bearer(req));
  }

  @Endpoint("Correct your pilot name or record one marketing choice", {
    description:
      "Synthetic pilot only. Use the settings version and exactly one change. Contact identifiers, sign-in and transactional preferences do not change. No message is scheduled or sent. A retry confirms the original command, not the latest preference; read the settings again. Live wording, contact verification and retention require approval.",
    auth: "customer",
    headers: [idempotencyKey()],
    body: dto.buyerChange,
    response: docs.changeRecorded,
    errors: [
      badKey,
      401,
      [404, "Self-service is disabled."],
      [
        409,
        "Settings changed or command key already used for different input.",
      ],
    ],
  })
  @Public()
  @Patch("store/account/settings")
  @PrivateResponse()
  changeSettings(
    @Req() req: Request,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.changeSettings(bearer(req), key, body);
  }

  @Endpoint("Check out at retail prices with your account", {
    description:
      "Same retail cart review and hold as POST /checkout. The verified session supplies the contact. Repeat the accountKey from GET /store/account and the unchanged cart review. A matching retry returns the original order.",
    headers: [cartToken, idempotencyKey()],
    auth: "customer",
    body: dto.accountCheckout,
    response: docs.checkoutPlaced,
    errors: [badKey, 401, unknownCart, 409, offlineOnly],
  })
  @Public()
  @Post("checkout/account")
  @PrivateResponse()
  checkoutAccount(
    @Req() req: Request,
    @CartSecret() token: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.checkoutAccount(token, bearer(req), key, body);
  }

  @Endpoint("List your signed-in orders", {
    description:
      "Newest first. Only orders placed through verified retail or trade checkout are included. Phone matches, counter orders and earlier unverified orders are excluded.",
    auth: "customer",
    query: dto.buyerOrderPage,
    response: docs.buyerOrders,
    errors: [400, 401],
  })
  @Public()
  @Get("store/orders")
  @PrivateResponse()
  buyerOrders(@Req() req: Request, @Query() query: unknown) {
    return this.commerce.buyerOrders(bearer(req), query);
  }

  @Endpoint("Add a previous selection to your cart", {
    description:
      "Supply both cartId and X-Cart-Token, or neither for a new cart. Keeps existing lines and tops up matching options to at least the original quantities. Unavailable or changed options reject the whole command. Review current retail prices in the cart or request a new trade quote. No reservation or purchase. Retry a lost reply in the same session with the same key.",
    auth: "customer",
    headers: [{ ...cartToken, required: false }, idempotencyKey()],
    body: dto.orderAgain,
    response: docs.reordered,
    errors: [
      badKey,
      401,
      [404, "No such verified order or cart."],
      [
        409,
        "Cart closed, unavailable selection, cart limit or conflicting retry.",
      ],
    ],
  })
  @Public()
  @Post("store/orders/reorder")
  @PrivateResponse()
  orderAgain(
    @Req() req: Request,
    @CartSecret() token: string | undefined,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.orderAgain(bearer(req), token, key, body);
  }

  @Endpoint("Look up an order", {
    description:
      "The buyer's own view of an order: totals, balance, lines and status history. Needs the order number and its `X-Order-Token`; no contact details or staff notes are returned.",
    params: { number: "Order number, `HI-` followed by 24 hex characters." },
    headers: [orderToken],
    response: docs.guestOrder,
    errors: [
      [400, "The order number is malformed."],
      [404, "No such order, or the order token does not match."],
    ],
  })
  @Public()
  @Get("orders/:number")
  @PrivateResponse()
  lookup(@Param("number") number: string, @OrderSecret() token: string) {
    return this.commerce.lookup(number, token);
  }

  @Endpoint("Start a payment for an order", {
    description:
      "Opens (or returns the already-open) test payment attempt for a pending-payment order that has not expired. The offline test provider later reports the outcome through the payment webhook.",
    headers: [orderToken, idempotencyKey()],
    body: dto.initiation,
    response: docs.paymentInitiated,
    ok: "The payment and its open attempt.",
    errors: [
      badKey,
      [404, "No such order, or the order token does not match."],
      [
        409,
        "The order is not awaiting payment or has expired, the payment cannot be retried, or the Idempotency-Key was used with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Public()
  @Post("payments/initiate")
  @PrivateResponse()
  initiate(
    @OrderSecret() token: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.initiate(token, key, body);
  }

  @Endpoint("Receive a payment provider event", {
    description:
      "Settles or fails a payment attempt from a provider event. Only the offline `test` provider exists in this pilot. The `X-Test-Signature` header must be a valid signature of the body. Delivery is idempotent per `eventId`: a repeat of the same event is acknowledged without effect, a different payload under the same `eventId` is a conflict. A success that arrives after the order expired settles nothing and is recorded for staff review.",
    webhook: "the payment provider",
    headers: [
      {
        name: "X-Test-Signature",
        required: true,
        description: "Offline provider signature; never exposed to a browser.",
      },
    ],
    params: { provider: "Provider identifier. Only `test` is accepted." },
    body: dto.callback,
    response: docs.callbackReceived,
    ok: "The event was accepted (or was an exact repeat).",
    errors: [
      [400, "The event body is malformed."],
      [403, "The provider signature is missing or invalid."],
      [404, "Unknown provider."],
      [
        409,
        "The references or amount do not match the attempt, the payment is already in a terminal state, the order expired before settlement, or the `eventId` was reused with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Public()
  @Post("webhooks/payments/:provider")
  @HttpCode(200)
  callback(
    @Param("provider") provider: string,
    @Headers("x-test-signature") signature: string,
    @Body() body: unknown,
  ) {
    return this.commerce.callback(provider, signature, body);
  }

  @Endpoint("Price a branch sale basket", {
    description:
      "Prices a counter basket without recording anything and says whether it can be submitted. Needs `sales.create`, `catalogue.read` and `inventory.read`; also `trade.manage` for the TRADE channel, `customers.manage` when a customer is attached and `discount.apply` when a discount is requested. Trade baskets must be fully paid at approved prices.",
    body: dto.saleQuote,
    response: docs.posQuote,
    ok: "The priced basket.",
    errors: [
      [
        400,
        "The basket is invalid, or the discount is not positive and below the subtotal.",
      ],
      [404, "The location or customer is not in the caller's branch."],
      [409, "An item is unavailable, or trade pricing rules are not met."],
    ],
  })
  @Requires("sales.create", "catalogue.read", "inventory.read")
  @Post("pos/quotes")
  @HttpCode(200)
  @PrivateResponse()
  quote(@Actor() a: Staff, @Body() body: unknown) {
    return this.commerce.posQuote(a, body);
  }

  @Endpoint("Record a branch sale", {
    description:
      "Records a counter sale with a cash tender, posts the stock movements and issues a receipt number. A tender below the total leaves the order CONFIRMED with a balance; settle it with `POST /pos/sales/{id}/tenders`. Send the quote's `pricingKey` as `expectedPricing` so a price change since the quote is rejected. Retrying with the same `Idempotency-Key` and payload returns the original sale. Same permissions as the quote.",
    headers: [idempotencyKey()],
    body: dto.sale,
    response: docs.posSale,
    ok: "The recorded sale.",
    errors: [
      badKey,
      [404, "The location or customer is not in the caller's branch."],
      [
        409,
        "Not enough stock, pricing changed since the quote, trade rules are not met, or the Idempotency-Key was used with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Requires("sales.create", "catalogue.read", "inventory.read")
  @Post("pos/sales")
  @PrivateResponse()
  sale(@Actor() a: Staff, @CommandKey() key: string, @Body() body: unknown) {
    return this.commerce.pos(a, key, body);
  }

  @Endpoint("Add a cash tender to a part-paid sale", {
    description:
      "Records a further test cash payment against a branch sale that is awaiting its balance. The order completes when the balance reaches zero.",
    params: { id: uuidParam("Order id of the part-paid branch sale.") },
    headers: [idempotencyKey()],
    body: dto.tender,
    response: docs.posTender,
    ok: "The order after the tender.",
    errors: [
      badKey,
      [404, "No such order in the caller's branch."],
      [
        409,
        "The order is not awaiting a balance payment, a refund review is pending, or the Idempotency-Key was used with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Requires("sales.create")
  @Post("pos/sales/:id/tenders")
  @PrivateResponse()
  tender(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.tender(a, id, key, body);
  }

  @Endpoint("List orders", {
    description:
      "Orders of the caller's branch, newest first, optionally narrowed to one reference or status. `reference` matches an order number or a receipt number exactly. Use `nextOffset` to page.",
    query: dto.list,
    queryNotes: {
      reference:
        "Full order or receipt reference in the staff member’s branch.",
      status: "Only orders currently in this status.",
      offset: "Orders to skip, newest first.",
      limit: "Maximum orders to return.",
    },
    response: docs.orderList,
    errors: [[400, "A filter is invalid."]],
  })
  @Requires("orders.read")
  @Get("admin/orders")
  @PrivateResponse()
  list(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.list(a, q);
  }

  @Endpoint("Show an order", {
    description:
      "Everything staff see about one order: totals, customer contact, fulfilment and shipment, status history, receipt, lines, tenders and refunds.",
    params: { id: orderParam },
    response: docs.orderDetail,
    errors: [[400, "The id is malformed."], unknownOrder],
  })
  @Requires("orders.read")
  @Get("admin/orders/:id")
  @PrivateResponse()
  detail(@Actor() a: Staff, @Param("id") id: string) {
    return this.commerce.detail(a, id);
  }

  @Endpoint("Show an order's receipt", {
    description:
      "The branch receipt as issued, plus where the order stands now (later payments, refunds, balance).",
    params: { id: orderParam },
    response: docs.receipt,
    errors: [
      [400, "The id is malformed."],
      [404, "The order has no receipt in the caller's branch."],
    ],
  })
  @Requires("orders.read")
  @Get("admin/orders/:id/receipt")
  @PrivateResponse()
  receipt(@Actor() a: Staff, @Param("id") id: string) {
    return this.commerce.receipt(a, id);
  }

  @Endpoint("Move an order to its next status", {
    description:
      "Advances fulfilment (processing, ready, shipped, completed) or cancels an unpaid pending order. Only transitions allowed for the order's fulfilment method are accepted, and fulfilment needs a settled payment and no open refund request. Cancelling needs a `reason` and releases the stock hold. The change is audited.",
    params: { id: orderParam },
    headers: [idempotencyKey()],
    body: dto.advance,
    response: docs.orderSummary,
    ok: "The order after the change.",
    errors: [
      badKey,
      [404, "No such order in the caller's branch."],
      [
        409,
        "The transition is not allowed, payment is not settled, a refund is pending, or the Idempotency-Key was used with a different payload.",
      ],
    ],
  })
  @Requires("orders.manage")
  @Patch("admin/orders/:id/status")
  @PrivateResponse()
  advance(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.advance(a, id, key, body);
  }

  @Endpoint("Request a refund or return", {
    description:
      "Asks for a refund against a captured payment, optionally with returned items and what to do with each (restock, quarantine or discard). Nothing moves until a different staff member approves it with `PATCH /admin/refunds/{id}`. The amount may not exceed the captured funds not already refunded or requested, and returned quantities may not exceed what was sold. The request is audited.",
    params: { id: uuidParam("Payment id.") },
    headers: [idempotencyKey()],
    body: dto.refund,
    response: docs.refundRequested,
    ok: "The pending refund request.",
    errors: [
      [
        400,
        "The body is invalid, the Idempotency-Key is missing or not a UUID, or a return line is not on this order.",
      ],
      [404, "No such payment in the caller's branch."],
      [
        409,
        "The payment is not captured, the order is not refundable, the amount or quantity is too large, or the Idempotency-Key was used with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Requires("orders.manage")
  @Post("admin/payments/:id/refunds")
  @PrivateResponse()
  requestRefund(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.requestRefund(a, id, key, body);
  }

  @Endpoint("Approve or reject a refund", {
    description:
      "Decides a requested refund. The approver must be a different staff member from the requester. Approval reverses the money, updates the order, and posts any restock or quarantine movements; rejection changes nothing else. The decision is audited.",
    params: { id: uuidParam("Refund id.") },
    headers: [idempotencyKey()],
    body: dto.decision,
    response: docs.refundDecided,
    ok: "The decided refund.",
    errors: [
      [
        400,
        "The body is invalid, or the Idempotency-Key is missing or not a UUID.",
      ],
      [403, "The caller requested this refund and may not also decide it."],
      [404, "No such refund in the caller's branch."],
      [
        409,
        "The refund was already decided, needs reconciliation, or the Idempotency-Key was used with a different payload.",
      ],
      offlineOnly,
    ],
  })
  @Requires("payments.refund")
  @Patch("admin/refunds/:id")
  @PrivateResponse()
  decideRefund(
    @Actor() a: Staff,
    @Param("id") id: string,
    @CommandKey() key: string,
    @Body() body: unknown,
  ) {
    return this.commerce.decideRefund(a, id, key, body);
  }

  @Endpoint("Sales report", {
    description:
      "Sales for the caller's branch grouped by currency and channel, for orders created in the period (default: the last 30 days; at most 366 days). Pending and cancelled orders are excluded. `reconciliationExceptions` counts orders whose figures do not agree.",
    query: dto.report,
    queryNotes: {
      from: "Start of the period (ISO 8601 with offset). Defaults to 30 days before `to`.",
      to: "End of the period, exclusive (ISO 8601 with offset). Defaults to now.",
    },
    response: docs.salesReport,
    errors: [
      [
        400,
        "A date is invalid, or the period is empty or longer than 366 days.",
      ],
    ],
  })
  @Requires("reports.read")
  @Get("admin/reports/sales")
  @PrivateResponse()
  report(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.report(a, q);
  }

  @Endpoint("Sales margin report", {
    description:
      "The sales report with stock cost and margin per row. `cost` and `margin` are null whenever any cost in the group is unknown or refunds exist, rather than guessed. Needs `cost.read` as well.",
    query: dto.report,
    queryNotes: {
      from: "Start of the period (ISO 8601 with offset). Defaults to 30 days before `to`.",
      to: "End of the period, exclusive (ISO 8601 with offset). Defaults to now.",
    },
    response: docs.marginReport,
    errors: [
      [
        400,
        "A date is invalid, or the period is empty or longer than 366 days.",
      ],
    ],
  })
  @Requires("reports.read", "cost.read")
  @Get("admin/reports/sales/margin")
  @PrivateResponse()
  margin(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.report(a, q, true);
  }

  @Endpoint("Branch overview", {
    description:
      "The sales report plus Nairobi-day totals, the previous equally long period for comparison, and the top campaign sources by orders (up to 10 per currency and kind).",
    query: dto.report,
    queryNotes: {
      from: "Start of the period (ISO 8601 with offset). Defaults to 30 days before `to`.",
      to: "End of the period, exclusive (ISO 8601 with offset). Defaults to now.",
    },
    response: docs.overview,
    errors: [
      [
        400,
        "A date is invalid, or the period is empty or longer than 366 days.",
      ],
    ],
  })
  @Requires("reports.read")
  @Get("admin/reports/overview")
  @PrivateResponse()
  overview(@Actor() a: Staff, @Query() q: unknown) {
    return this.commerce.overview(a, q);
  }

  @Endpoint("Download the sales report as CSV", {
    description:
      "The sales report rows as a CSV attachment (`sales.csv`) with CRLF line endings.",
    query: dto.report,
    queryNotes: {
      from: "Start of the period (ISO 8601 with offset). Defaults to 30 days before `to`.",
      to: "End of the period, exclusive (ISO 8601 with offset). Defaults to now.",
    },
    response: docs.csv,
    ok: "The CSV file.",
    errors: [
      [
        400,
        "A date is invalid, or the period is empty or longer than 366 days.",
      ],
    ],
  })
  @Requires("reports.read")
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
