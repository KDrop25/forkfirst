"use server";

import { revokeConnectedApp } from "@forkfirst/mcp";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";

/** Revokes one connection and every token issued under it. Other users' grants are never touched. */
export async function revokeAppAction(formData: FormData): Promise<void> {
  const userId = await requireUserId("/settings/connected-apps");
  const grantId = String(formData.get("grantId") ?? "");
  const done = grantId ? await revokeConnectedApp(appDb(), userId, grantId) : false;
  redirect(`/settings/connected-apps?status=${done ? "revoked" : "not_found"}`);
}
