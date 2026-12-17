import { NextResponse } from "next/server";
import { api, capability, isGone, segment } from "@/lib/api";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** The shopper's own piece count for the header bag; read after each page change, never cached or shared. */
export async function GET() {
  const c = await capability("bag");
  if (!c) return NextResponse.json({ units: 0 }, { headers });
  try {
    // A count only: the API sums the lines without pricing them, reading stock or building checkout options.
    const cart = await api<{ units: number; submitted: boolean }>(
      `carts/${segment(c.id)}/units`,
      "GET",
      undefined,
      { "X-Cart-Token": c.token },
    );
    // A cart sent to checkout can't take more items; the cart page offers a new one.
    return NextResponse.json(
      { units: cart.submitted ? 0 : cart.units },
      { headers },
    );
  } catch (e) {
    if (isGone(e)) return NextResponse.json({ units: 0 }, { headers });
    return NextResponse.json({ units: null }, { status: 503, headers });
  }
}
