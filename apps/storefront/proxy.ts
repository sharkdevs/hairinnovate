import { NextResponse, type NextRequest } from "next/server";
import { landingCampaign } from "./lib/attribution";
import { cookieName } from "./lib/preview-scope";

export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const campaignCookie = cookieName("campaign");
  if (
    request.method !== "GET" ||
    request.headers.get("purpose") === "prefetch" ||
    request.headers.get("sec-purpose")?.includes("prefetch")
  )
    return response;
  const campaign = landingCampaign({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.searchParams,
    referer: request.headers.get("referer"),
    host: request.nextUrl.hostname,
    current: request.cookies.get(campaignCookie)?.value,
  });
  if (campaign)
    response.cookies.set(campaignCookie, JSON.stringify(campaign), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
  return response;
}
// Next removes router prefetch headers before the proxy runs, so exclude those requests here.
export const config = {
  matcher: [
    {
      source: "/",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "next-router-segment-prefetch" },
      ],
    },
    {
      source: "/shop/:path*",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "next-router-segment-prefetch" },
      ],
    },
    {
      source: "/services",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "next-router-segment-prefetch" },
      ],
    },
    {
      source: "/contact",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "next-router-segment-prefetch" },
      ],
    },
  ],
};
