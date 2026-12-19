"use server";

import { alertChannels } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";
import { verifiedChannel } from "@/lib/link-channel";

const PAUSE_MS = 7 * 24 * 3600 * 1000;

export async function unsubscribeAction(formData: FormData): Promise<void> {
  const token = String(formData.get("t") ?? "");
  const channel = await verifiedChannel(token, "unsub");
  if (channel) await appDb().delete(alertChannels).where(eq(alertChannels.id, channel.id));
  redirect(`/alerts/unsubscribe?t=${encodeURIComponent(token)}&done=${channel ? 1 : 0}`);
}

export async function pauseAction(formData: FormData): Promise<void> {
  const token = String(formData.get("t") ?? "");
  const undo = formData.get("undo") === "1";
  const channel = await verifiedChannel(token, "pause");
  if (channel) {
    await appDb()
      .update(alertChannels)
      .set({ pausedUntil: undo ? null : new Date(Date.now() + PAUSE_MS) })
      .where(eq(alertChannels.id, channel.id));
  }
  redirect(`/alerts/pause?t=${encodeURIComponent(token)}&done=${channel ? (undo ? "undo" : "paused") : "0"}`);
}

export async function confirmAction(formData: FormData): Promise<void> {
  const token = String(formData.get("t") ?? "");
  const channel = await verifiedChannel(token, "confirm");
  if (channel && channel.confirmedAt === null) {
    await appDb()
      .update(alertChannels)
      .set({ confirmedAt: new Date() })
      .where(eq(alertChannels.id, channel.id));
  }
  redirect(`/alerts/confirm?t=${encodeURIComponent(token)}&done=${channel ? 1 : 0}`);
}
