"use server";

import { users } from "@forkfirst/db";
import { type Level, type SkillInput, saveSkills } from "@forkfirst/skills";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { skillCatalogue, skillKeys } from "@/lib/skills";

const BASE = "/settings/profile/resume";

/** Records that the user is 18 or over. Needed before a resume can be uploaded. */
export async function confirmAgeAction(): Promise<void> {
  const userId = await requireUserId(BASE);
  await appDb().update(users).set({ ageConfirmedAt: new Date() }).where(eq(users.id, userId));
  redirect(BASE);
}

/**
 * Saves only the skills the user ticked on the candidate list. The list came from the upload response, which
 * carries skill slugs and levels only. No resume file or text reaches this action.
 */
export async function saveResumeSkillsAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  const catalogue = skillCatalogue().skills;
  const inputs: SkillInput[] = [];
  for (const slug of formData.getAll("skill")) {
    if (typeof slug !== "string" || !catalogue.some((s) => s.slug === slug)) continue;
    const raw = Number(formData.get(`level-${slug}`));
    if (!Number.isInteger(raw) || raw < 1 || raw > 4) continue;
    inputs.push({ slug, level: raw as Level, source: "resume", confirmed: true });
  }
  if (inputs.length > 0) await saveSkills(appDb(), skillKeys(), userId, inputs);
  redirect(`/settings/profile?status=saved&from=resume&count=${inputs.length}`);
}
