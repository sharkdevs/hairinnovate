"use server";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import {
  api,
  capability,
  forget,
  saveCapability,
  ShopError,
  text,
} from "./api";
export async function customerLogin(_: Result, f: FormData): Promise<Result> {
  const phone = text(f, "phone", 48),
    password = f.get("password");
  if (
    !phone ||
    typeof password !== "string" ||
    !password ||
    password.length > 256
  )
    return { error: "Enter your phone number and password." };
  try {
    const r = await api<{ token: string; customer: { id: string } }>(
      "store/auth/login",
      "POST",
      { phone, password },
    );
    await saveCapability("buyer", r.customer.id, r.token);
  } catch (e) {
    return {
      error:
        e instanceof ShopError && e.status < 500
          ? "Sign-in was not accepted. Check your details or try again later."
          : "Sign-in is unavailable. Try again.",
    };
  }
  redirect("/account");
}
export async function customerLogout() {
  const c = await capability("buyer");
  if (c)
    try {
      await api("store/auth/logout", "POST", undefined, {
        Authorization: `Bearer ${c.token}`,
      });
    } catch (e) {
      if (!(e instanceof ShopError && e.status === 401)) throw e;
    }
  await forget("buyer");
  redirect("/account");
}
