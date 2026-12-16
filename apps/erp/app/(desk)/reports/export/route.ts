import { cookies } from "next/headers";
import { STAFF_COOKIE } from "@/lib/api";
import { reportRange } from "@/lib/reports";
export async function GET(request: Request) {
  const token = (await cookies()).get(STAFF_COOKIE)?.value,
    q = new URL(request.url).searchParams;
  if (!token) return new Response("Sign in required.", { status: 401 });
  const range = reportRange({
    from: q.get("from") ?? "",
    to: q.get("to") ?? "",
  });
  if (!range) return new Response("Invalid reporting dates.", { status: 400 });
  const base = (
    process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1"
  ).replace(/\/$/, "");
  const r = await fetch(`${base}/admin/reports/sales.csv?${range}`, {
    cache: "no-store",
    redirect: "error",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) return new Response("Report unavailable.", { status: r.status });
  return new Response(r.body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'attachment; filename="sales-report.csv"',
    },
  });
}
