"use server";

import { checkOptOut } from "@forkfirst/alerts";
import { issues, repos } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";

/**
 * Checks the owner's opt-out marker on GitHub (read-only). When found, the repo is stored as opted out
 * and its issues are retired at once. The site never writes to GitHub.
 */
export async function checkOptOutAction(formData: FormData): Promise<void> {
  const name = String(formData.get("repo") ?? "").trim();
  const result = await checkOptOut(name, { token: process.env.GITHUB_TOKEN || undefined });
  if (result.status !== "opted_out") {
    redirect(`/maintainers/opt-out?status=${result.status}&repo=${encodeURIComponent(name)}`);
  }
  const db = appDb();
  await db
    .insert(repos)
    .values({
      githubId: BigInt(result.githubId),
      fullName: result.fullName,
      owner: result.owner,
      name: result.name,
      optedOut: true,
      eligible: false,
    })
    .onConflictDoUpdate({
      target: repos.githubId,
      set: { optedOut: true, eligible: false, updatedAt: new Date() },
    });
  const [repo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(eq(repos.githubId, BigInt(result.githubId)));
  if (repo) {
    await db
      .update(issues)
      .set({ active: false, retiredReason: "opted_out" })
      .where(eq(issues.repoId, repo.id));
  }
  redirect(`/maintainers/opt-out?status=opted_out&repo=${encodeURIComponent(result.fullName)}`);
}
