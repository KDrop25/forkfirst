import { accounts, users } from "@forkfirst/db";
import { fetchGithubLanguages } from "@forkfirst/skills";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { appDb } from "@/lib/db";
import { githubApiUrl, githubEnabled } from "@/lib/env";
import { safePath } from "@/lib/safe-path";
import { requireUserId } from "@/lib/session";
import { skillCatalogue } from "@/lib/skills";
import { saveLanguagesAction, skipLanguagesAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pre-fill languages" };

/**
 * Optional step after the first GitHub sign-in. Detected languages are unticked; nothing is saved until the user
 * ticks some and chooses Save languages. Skip, or any sign-in that is not GitHub, goes straight to the next page.
 */
export default async function LanguagesPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  const next = safePath(sp.next);
  const userId = await requireUserId("/sign-in/languages");
  const db = appDb();
  const [user] = await db
    .select({ promptedAt: users.languagesPromptedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (user?.promptedAt) redirect(next);

  const [account] = githubEnabled()
    ? await db
        .select({ token: accounts.access_token })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), eq(accounts.provider, "github")))
        .limit(1)
    : [];
  if (!account?.token) redirect(next);

  let detected: Awaited<ReturnType<typeof fetchGithubLanguages>> = { languages: [], truncated: false };
  let failed = false;
  try {
    detected = await fetchGithubLanguages({
      baseUrl: githubApiUrl(),
      token: account.token,
      catalogue: skillCatalogue().skills,
    });
  } catch {
    failed = true;
  }

  return (
    <div className="mx-auto flex max-w-[460px] flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl">Pre-fill languages from your public repos?</h1>
        <p className="text-sm text-muted">
          We read the languages of your public repos that are not forks or archives. Nothing is saved until
          you tick a language and choose Save languages.
        </p>
      </header>

      {failed ? (
        <Notice tone="error">
          We couldn&apos;t read your repos just now. You can add languages on your profile later.
        </Notice>
      ) : null}
      {!failed && detected.truncated ? (
        <Notice tone="error">GitHub limited the read, so this list may be incomplete.</Notice>
      ) : null}

      {detected.languages.length === 0 && !failed ? (
        <p className="text-sm">
          No public repo languages were found. You can add languages on your profile later.
        </p>
      ) : null}

      <form className="flex flex-col gap-5">
        <input type="hidden" name="next" value={next} />
        {detected.languages.length > 0 ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Languages found in your repos</legend>
            {detected.languages.map((lang) => (
              <label key={lang.slug} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="lang" value={lang.slug} className="size-4 accent-accent" />
                <span>
                  {lang.name}{" "}
                  <span className="num text-muted">
                    · {lang.repos} repo{lang.repos === 1 ? "" : "s"}
                  </span>
                </span>
                <input type="hidden" name={`level-${lang.slug}`} value={lang.level} />
              </label>
            ))}
          </fieldset>
        ) : null}

        <div className="flex flex-wrap gap-3">
          {detected.languages.length > 0 ? (
            <Button formAction={saveLanguagesAction}>Save languages</Button>
          ) : null}
          <Button variant="secondary" formAction={skipLanguagesAction}>
            Skip
          </Button>
        </div>
      </form>
    </div>
  );
}
