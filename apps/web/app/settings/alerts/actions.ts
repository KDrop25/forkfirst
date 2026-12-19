"use server";

import { randomBytes } from "node:crypto";
import { buildConfirmLink } from "@forkfirst/alerts";
import { alertChannels, savedFilters, telegramLinkCodes, users } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb, appTransports } from "@/lib/db";
import { linkSecret, siteUrl } from "@/lib/env";
import { requireUserId } from "@/lib/session";

const PAUSE_MS = 7 * 24 * 3600 * 1000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const BASE = "/settings/alerts";

export async function addEmailAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  const address = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!EMAIL.test(address)) redirect(`${BASE}?status=bad_email`);
  const db = appDb();
  const [me] = await db.select().from(users).where(eq(users.id, userId));
  if (me && me.email === address) redirect(`${BASE}?status=is_account`);

  await db.insert(alertChannels).values({ userId, kind: "email", address }).onConflictDoNothing();
  const [channel] = await db
    .select()
    .from(alertChannels)
    .where(
      and(
        eq(alertChannels.userId, userId),
        eq(alertChannels.kind, "email"),
        eq(alertChannels.address, address),
      ),
    );
  if (!channel) throw new Error("channel was not stored");
  if (channel.confirmedAt) redirect(`${BASE}?status=already_confirmed`);

  const email = appTransports().email;
  if (!email) redirect(`${BASE}?status=not_configured`);
  const link = buildConfirmLink({
    siteUrl: siteUrl(),
    secret: linkSecret(),
    userId,
    channelId: channel.id,
    nowSeconds: Math.floor(Date.now() / 1000),
  });
  const sent = await email.send({
    to: address,
    subject: "Confirm your ForkFirst alert address",
    text: `Confirm that you want ForkFirst alerts at this address: ${link}\n\nIf you did not ask for this, ignore this email. Nothing is sent until you confirm.`,
    html: `<p>Confirm that you want ForkFirst alerts at this address:</p><p><a href="${link}">Confirm address</a></p><p>If you did not ask for this, ignore this email. Nothing is sent until you confirm.</p>`,
    headers: {},
  });
  redirect(`${BASE}?status=${sent.ok ? "confirm_sent" : "send_failed"}`);
}

export async function removeChannelAction(id: number): Promise<void> {
  const userId = await requireUserId(BASE);
  await appDb()
    .delete(alertChannels)
    .where(and(eq(alertChannels.id, id), eq(alertChannels.userId, userId)));
  redirect(`${BASE}?status=removed`);
}

export async function createTelegramCodeAction(): Promise<void> {
  const userId = await requireUserId(BASE);
  const code = randomBytes(6).toString("base64url").slice(0, 8);
  await appDb()
    .insert(telegramLinkCodes)
    .values({ code, userId, expiresAt: new Date(Date.now() + 10 * 60 * 1000) });
  redirect(`${BASE}?code=${code}`);
}

export async function savePushSubscriptionAction(json: string): Promise<{ ok: boolean }> {
  const userId = await requireUserId(BASE);
  let parsed: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false };
  }
  const endpoint = typeof parsed.endpoint === "string" ? parsed.endpoint : "";
  const p256dh = typeof parsed.keys?.p256dh === "string" ? parsed.keys.p256dh : "";
  const auth = typeof parsed.keys?.auth === "string" ? parsed.keys.auth : "";
  if (!endpoint.startsWith("https://") || !p256dh || !auth) return { ok: false };
  await appDb()
    .insert(alertChannels)
    .values({ userId, kind: "push", address: endpoint, meta: { p256dh, auth }, confirmedAt: new Date() })
    .onConflictDoUpdate({
      target: [alertChannels.userId, alertChannels.kind, alertChannels.address],
      set: { meta: { p256dh, auth }, confirmedAt: new Date(), pausedUntil: null },
    });
  return { ok: true };
}

export async function pauseAllAction(): Promise<void> {
  const userId = await requireUserId(BASE);
  await appDb()
    .update(alertChannels)
    .set({ pausedUntil: new Date(Date.now() + PAUSE_MS) })
    .where(eq(alertChannels.userId, userId));
  redirect(`${BASE}?status=paused_all`);
}

/** Removes every channel and switches off every saved filter. Confirmed by a dialog in the form. */
export async function unsubscribeEverythingAction(): Promise<void> {
  const userId = await requireUserId(BASE);
  const db = appDb();
  await db.delete(alertChannels).where(eq(alertChannels.userId, userId));
  await db
    .update(savedFilters)
    .set({ active: false, updatedAt: new Date() })
    .where(eq(savedFilters.userId, userId));
  redirect(`${BASE}?status=unsubscribed_all`);
}
