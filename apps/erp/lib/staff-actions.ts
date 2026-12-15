"use server";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, issue, requirePerm, seg, text } from "./api";
export async function createStaff(_: Result, f: FormData): Promise<Result> {
  await requirePerm("users.manage");
  const password = f.get("password");
  if (
    typeof password !== "string" ||
    password.length < 14 ||
    password.length > 256
  )
    return {
      error: "Use a password of 14–256 characters for this staff account.",
    };
  try {
    await call("admin/users", "POST", {
      name: text(f, "name", 120),
      email: text(f, "email", 254),
      password,
      role: text(f, "role", 50),
    });
  } catch (e) {
    return { error: issue(e) };
  }
  redirect("/team");
}
export async function staffAccess(
  id: string,
  active: boolean,
  _: Result,
  f: FormData,
): Promise<Result> {
  const u = await requirePerm("users.manage");
  if (u.id === id || !f.has("confirm"))
    return { error: "Confirm the change for another staff member." };
  try {
    await call(`admin/users/${seg(id)}`, "PATCH", { active });
  } catch (e) {
    return { error: issue(e) };
  }
  redirect("/team");
}
