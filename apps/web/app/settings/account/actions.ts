"use server";

import { deleteAccount } from "@forkfirst/skills";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";

/** Deletes the account and everything derived from it. The form requires the word DELETE. */
export async function deleteAccountAction(formData: FormData): Promise<void> {
  const userId = await requireUserId("/settings/account");
  if (String(formData.get("confirm") ?? "") !== "DELETE") redirect("/settings/account?status=not_confirmed");
  await deleteAccount(appDb(), userId);
  await signOut({ redirectTo: "/?status=account_deleted" });
}
