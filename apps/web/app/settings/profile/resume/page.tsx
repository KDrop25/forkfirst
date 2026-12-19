import { users } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { skillKeysConfigured } from "@/lib/skills";
import { confirmAgeAction } from "./actions";
import { ResumeUpload } from "./ResumeUpload";

export const dynamic = "force-dynamic";
export const metadata = { title: "Upload a resume" };

export default async function ResumePage() {
  const userId = await requireUserId("/settings/profile/resume");
  const [me] = await appDb()
    .select({ ageConfirmedAt: users.ageConfirmedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const over18 = Boolean(me?.ageConfirmedAt);

  return (
    <div className="flex max-w-[68ch] flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl md:text-3xl">Upload a resume</h1>
        <p className="text-muted">Optional. It only suggests skills; you decide what is saved.</p>
      </header>

      {!skillKeysConfigured() ? (
        <Notice tone="error">
          Skill profiles are not set up on this server (SKILL_DATA_KEY is missing).
        </Notice>
      ) : null}

      <section aria-labelledby="notice" className="flex flex-col gap-3 rounded-lg border border-line p-5">
        <h2 id="notice" className="text-lg">
          What happens to your resume
        </h2>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
          <li>The file is read in memory on our server to find skill names. It is never written to disk.</li>
          <li>The file and the text are deleted as soon as the list of skills is made.</li>
          <li>Resume text is never saved to the database, logs, error trackers or backups.</li>
          <li>Only the skills you tick and save are kept, with the level you set.</li>
          <li>You must be 18 or over. We ask you to confirm this before the upload is allowed.</li>
        </ul>
      </section>

      {!over18 ? (
        <form action={confirmAgeAction} className="flex flex-col gap-4 rounded-lg border border-line p-5">
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" name="over18" required className="size-4 accent-[var(--c-accent)]" />I am
            18 or over, and I have read the notice above.
          </label>
          <div>
            <Button>Continue</Button>
          </div>
        </form>
      ) : (
        <ResumeUpload />
      )}
    </div>
  );
}
