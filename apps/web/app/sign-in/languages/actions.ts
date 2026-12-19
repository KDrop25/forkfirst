"use server";

import { users } from "@forkfirst/db";
import { isLevel, type SkillInput, saveSkills } from "@forkfirst/skills";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";
import { safePath } from "@/lib/safe-path";
import { requireUserId } from "@/lib/session";
import { skillCatalogue, skillKeys } from "@/lib/skills";

const BASE = "/sign-in/languages";

async function markPrompted(userId: string): Promise<void> {
  await appDb().update(users).set({ languagesPromptedAt: new Date() }).where(eq(users.id, userId));
}

/**
 * Saves the languages the user ticked, as confirmed GitHub-sourced skills. Only slugs in the catalogue and
 * levels 1 to 4 are accepted, so a tampered form cannot write anything else.
 */
export async function saveLanguagesAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  const next = safePath(formData.get("next"));
  const catalogue = new Set(skillCatalogue().skills.map((s) => s.slug));
  const inputs: SkillInput[] = [];
  for (const slug of new Set(formData.getAll("lang").map(String))) {
    if (!catalogue.has(slug)) continue;
    const level = Number(formData.get(`level-${slug}`));
    if (!isLevel(level)) continue;
    inputs.push({ slug, level, source: "github", confirmed: true });
  }
  if (inputs.length > 0) await saveSkills(appDb(), skillKeys(), userId, inputs);
  await markPrompted(userId);
  redirect(next);
}

/** Skipping stores nothing and never asks again. Languages can still be added on the profile page. */
export async function skipLanguagesAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  await markPrompted(userId);
  redirect(safePath(formData.get("next")));
}
