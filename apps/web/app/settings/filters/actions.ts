"use server";

import { savedFilters } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb, appTransports } from "@/lib/db";
import { linkSecret } from "@/lib/env";
import { requireUserId } from "@/lib/session";
import { sendTestAlertFor } from "@/lib/test-alert";
import { parseFilterForm } from "./parse";

const BASE = "/settings/filters";

function formRedirectErrors(errors: Record<string, string>, returnTo: string): never {
  redirect(`${returnTo}?${new URLSearchParams({ error: Object.keys(errors).join(",") }).toString()}`);
}

export async function createFilterAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(`${BASE}/new`);
  const parsed = parseFilterForm(formData);
  if (!parsed.ok) formRedirectErrors(parsed.errors, `${BASE}/new`);
  const v = parsed.value;
  const [row] = await appDb()
    .insert(savedFilters)
    .values({
      userId,
      name: v.name,
      criteria: v.criteria,
      deliveryMode: v.mode,
      dailyHour: v.dailyHour,
      quietEnabled: v.quietEnabled,
      quietFrom: v.quietFrom,
      quietTo: v.quietTo,
      timezone: v.timezone,
      channels: v.channels,
    })
    .returning({ id: savedFilters.id });
  if (!row) throw new Error("filter was not saved");
  redirect(`${BASE}/${row.id}?saved=1`);
}

export async function updateFilterAction(id: number, formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  const parsed = parseFilterForm(formData);
  if (!parsed.ok) formRedirectErrors(parsed.errors, `${BASE}/${id}`);
  const v = parsed.value;
  await appDb()
    .update(savedFilters)
    .set({
      name: v.name,
      criteria: v.criteria,
      deliveryMode: v.mode,
      dailyHour: v.dailyHour,
      quietEnabled: v.quietEnabled,
      quietFrom: v.quietFrom,
      quietTo: v.quietTo,
      timezone: v.timezone,
      channels: v.channels,
      updatedAt: new Date(),
    })
    .where(and(eq(savedFilters.id, id), eq(savedFilters.userId, userId)));
  redirect(`${BASE}/${id}?saved=1`);
}

export async function toggleFilterAction(id: number): Promise<void> {
  const userId = await requireUserId(BASE);
  const db = appDb();
  const [f] = await db
    .select()
    .from(savedFilters)
    .where(and(eq(savedFilters.id, id), eq(savedFilters.userId, userId)));
  if (f) {
    await db
      .update(savedFilters)
      .set({ active: !f.active, updatedAt: new Date() })
      .where(eq(savedFilters.id, id));
  }
  redirect(BASE);
}

export async function deleteFilterAction(id: number): Promise<void> {
  const userId = await requireUserId(BASE);
  await appDb()
    .delete(savedFilters)
    .where(and(eq(savedFilters.id, id), eq(savedFilters.userId, userId)));
  redirect(BASE);
}

export async function sendTestAlertAction(id: number): Promise<void> {
  const userId = await requireUserId(BASE);
  const results = await sendTestAlertFor({
    db: appDb(),
    transports: appTransports(),
    userId,
    filterId: id,
    linkSecret: linkSecret(),
  });
  if (results === null) redirect(BASE);
  const encoded = results.map((r) => `${r.channel}:${r.outcome}`).join(",");
  redirect(`${BASE}/${id}?test=${encodeURIComponent(encoded || "none")}`);
}
