import { NextResponse, type NextRequest } from "next/server";
import { campaignCookie, campaignTags } from "./lib/attribution";

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  if (
    request.method !== "GET" ||
    request.headers.has("next-router-prefetch") ||
    request.headers.get("purpose") === "prefetch"
  )
    return response;
  const tags = campaignTags((key) =>
    request.nextUrl.searchParams.get(`utm_${key}`),
  );
  if (tags)
    response.cookies.set(campaignCookie, JSON.stringify(tags), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
  return response;
}
export const config = {
  matcher: [
    "/",
    "/shop/:path*",
    "/services/:path*",
    "/contact",
    "/account",
    "/cart",
    "/checkout",
  ],
};
