"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, issue, requirePerm, seg, StaffError, text } from "./api";
import {
  accessSignInChanged,
  accountSignInChanged,
  roleSignInChanged,
  sameSignIn,
} from "./sign-in-guard";
export async function createStaff(_: Result, f: FormData): Promise<Result> {
  const u = await requirePerm("users.manage");
  if (!sameSignIn(f, u)) return { error: accountSignInChanged };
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
  if (!sameSignIn(f, u)) return { error: accessSignInChanged };
  if (u.id === id || !f.has("confirm"))
    return { error: "Confirm the change for another staff member." };
  try {
    await call(`admin/users/${seg(id)}`, "PATCH", { active });
  } catch (e) {
    return { error: issue(e) };
  }
  redirect("/team");
}
// expectedRole is the role the page showed; the API refuses the change if it has moved on since.
export async function staffRole(
  id: string,
  expectedRole: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  const u = await requirePerm("users.manage");
  if (!sameSignIn(f, u)) return { error: roleSignInChanged };
  const role = text(f, "role", 50);
  if (u.id === id || !f.has("confirm") || !role)
    return {
      error:
        "Choose a new role and confirm the change for another staff member.",
    };
  try {
    await call(`admin/users/${seg(id)}/role`, "PUT", { expectedRole, role });
  } catch (e) {
    if (e instanceof StaffError && e.status === 409)
      return {
        error:
          "This person’s role changed after the page loaded. Reload the list and check their current role.",
      };
    return { error: issue(e) };
  }
  revalidatePath("/team");
  return {
    message: `Role changed to ${role}. Their open sessions have ended; they sign in again to use the new role.`,
  };
}
