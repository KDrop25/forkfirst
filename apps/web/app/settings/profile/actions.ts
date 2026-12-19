"use server";

import { accounts } from "@forkfirst/db";
import {
  cacheGithubHistory,
  confirmSkill,
  fetchGithubHistory,
  fetchGithubLogin,
  isLevel,
  type Level,
  loadProfile,
  readGithubHistoryCache,
  removeSkill,
  type SkillInput,
  saveSkills,
} from "@forkfirst/skills";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";
import { githubApiUrl, githubEnabled } from "@/lib/env";
import { requireUserId } from "@/lib/session";
import { skillCatalogue, skillKeys } from "@/lib/skills";

const BASE = "/settings/profile";

export async function saveSkillsAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  const db = appDb();
  const keys = skillKeys();
  const current = new Map((await loadProfile(db, keys, userId)).map((p) => [p.slug, p]));
  const toSave: SkillInput[] = [];
  const toRemove: string[] = [];
  for (const skill of skillCatalogue().skills) {
    const raw = formData.get(`level-${skill.slug}`);
    if (typeof raw !== "string") continue;
    const value = Number(raw);
    const existing = current.get(skill.slug);
    if (value === 0) {
      if (existing) toRemove.push(skill.slug);
      continue;
    }
    if (!isLevel(value)) continue;
    if (existing && existing.level === value) continue;
    toSave.push({ slug: skill.slug, level: value, source: "form", confirmed: true });
  }
  await saveSkills(db, keys, userId, toSave);
  for (const slug of toRemove) await removeSkill(db, keys, userId, slug);
  redirect(`${BASE}?status=saved`);
}

export async function confirmSkillAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  const slug = String(formData.get("slug") ?? "");
  if (!skillCatalogue().skills.some((s) => s.slug === slug)) redirect(`${BASE}?status=error`);
  await confirmSkill(appDb(), skillKeys(), userId, slug);
  redirect(`${BASE}?status=confirmed`);
}

export async function removeSkillAction(formData: FormData): Promise<void> {
  const userId = await requireUserId(BASE);
  const slug = String(formData.get("slug") ?? "");
  await removeSkill(appDb(), skillKeys(), userId, slug);
  redirect(`${BASE}?status=removed`);
}

/**
 * Reads the user's public GitHub history with their own token, or uses the cache for 7 days. The result
 * is saved as unconfirmed suggestions. A skill the user already confirmed is never overwritten.
 */
export async function githubHistoryAction(): Promise<void> {
  const userId = await requireUserId(BASE);
  if (!githubEnabled()) redirect(`${BASE}?status=github_off`);
  const db = appDb();
  const keys = skillKeys();
  const [account] = await db
    .select({ token: accounts.access_token })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.provider, "github")))
    .limit(1);
  if (!account?.token) redirect(`${BASE}?status=no_github`);
  const token = account.token;

  const now = new Date();
  let result = await readGithubHistoryCache(db, keys, userId, now);
  let fromCache = true;
  if (!result) {
    fromCache = false;
    const baseUrl = githubApiUrl();
    const login = await fetchGithubLogin(baseUrl, token);
    result = await fetchGithubHistory({
      baseUrl,
      token,
      login,
      catalogue: skillCatalogue().skills,
      now: () => now,
    });
    await cacheGithubHistory(db, keys, userId, result);
  }

  const confirmed = new Set(
    (await loadProfile(db, keys, userId)).filter((p) => p.confirmedAt !== null).map((p) => p.slug),
  );
  const suggestions: SkillInput[] = result.suggestions
    .filter((s) => !confirmed.has(s.slug))
    .map((s) => ({ slug: s.slug, level: s.level as Level, source: "github", confirmed: false }));
  await saveSkills(db, keys, userId, suggestions);
  const state = result.truncated ? "github_partial" : fromCache ? "github_cached" : "github_ready";
  redirect(`${BASE}?status=${state}`);
}
