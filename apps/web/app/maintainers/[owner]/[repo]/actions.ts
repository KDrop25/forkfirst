"use server";

import { issues, repos } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";
import { requireMaintainerRepo } from "@/lib/maintainer";

const MIN_CAP = 1;
const MAX_CAP = 25;

function segments(formData: FormData): { owner: string; name: string } {
  const fullName = String(formData.get("fullName") ?? "");
  const [owner, name] = fullName.split("/");
  if (!owner || !name) redirect("/maintainers");
  return { owner, name };
}

/** Saves the pause switch and the per-issue cap. Both are checked again on the server. */
export async function saveRepoSettingsAction(formData: FormData): Promise<void> {
  const { owner, name } = segments(formData);
  const { repo } = await requireMaintainerRepo(owner, name);
  const base = `/maintainers/${owner}/${name}`;

  const cap = Number(String(formData.get("cap") ?? "").trim());
  if (!Number.isInteger(cap) || cap < MIN_CAP || cap > MAX_CAP) redirect(`${base}?error=cap#cap`);

  await appDb()
    .update(repos)
    .set({ alertsPaused: formData.get("paused") === "on", alertCap: cap, updatedAt: new Date() })
    .where(eq(repos.id, repo.id));
  revalidatePath(base);
  redirect(`${base}?saved=settings`);
}

/** Turns the mentor flag on or off for one issue of this repo. */
export async function setMentorAction(formData: FormData): Promise<void> {
  const { owner, name } = segments(formData);
  const { repo } = await requireMaintainerRepo(owner, name);
  const base = `/maintainers/${owner}/${name}`;

  const issueId = Number(formData.get("issueId"));
  if (!Number.isInteger(issueId) || issueId <= 0) redirect(base);
  const mentor = formData.get("next") === "on";

  await appDb()
    .update(issues)
    .set({ mentorAvailable: mentor })
    .where(and(eq(issues.id, issueId), eq(issues.repoId, repo.id)));
  revalidatePath(base);
  redirect(`${base}?saved=mentor&issue=${issueId}`);
}
