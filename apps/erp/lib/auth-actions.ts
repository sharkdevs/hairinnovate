"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { call, StaffError, STAFF_COOKIE, text } from "./api";
import type { Result } from "@hair/ui/forms";

export async function login(_: Result, form: FormData): Promise<Result> {
  const email = text(form, "email", 254),
    password = form.get("password");
  if (!email || typeof password !== "string" || password.length > 256)
    return { error: "Enter your email address and password." };
  try {
    const otp = text(form, "otp", 6);
    const r = await call<{ token: string }>(
      "auth/login",
      "POST",
      { email, password, ...(otp ? { otp } : {}) },
      false,
    );
    (await cookies()).set(STAFF_COOKIE, r.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });
  } catch (e) {
    if (e instanceof StaffError && e.status === 429)
      return {
        error: "Too many sign-in attempts. Please wait before trying again.",
      };
    return {
      error:
        e instanceof StaffError && e.status < 500
          ? "Sign-in was not accepted. Check your credentials or try again later."
          : "The sign-in service is unavailable. Try again.",
    };
  }
  redirect("/");
}
export async function logout() {
  try {
    await call("auth/logout", "POST");
  } catch (e) {
    if (!(e instanceof StaffError && e.status === 401)) throw e;
  }
  (await cookies()).delete(STAFF_COOKIE);
  redirect("/login");
}
