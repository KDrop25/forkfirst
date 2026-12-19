import { users } from "@forkfirst/db";
import { analyseResume, RESUME_MAX_BYTES, ResumeRejected } from "@forkfirst/skills";
import { eq } from "drizzle-orm";
import { appDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { skillCatalogue } from "@/lib/skills";

// Privacy: this handler never logs the request, the file or any text from it, and stores nothing.
// The response carries skill slugs, names, levels and sources only. It is never cached.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache" };

function fail(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  const userId = await currentUserId();
  if (!userId) return fail(401, "Sign in to upload a resume.");
  const [me] = await appDb()
    .select({ ageConfirmedAt: users.ageConfirmedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!me?.ageConfirmedAt) return fail(403, "Confirm that you are 18 or over before uploading.");

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("resume");
  } catch {
    return fail(400, "Send the resume as a form upload.");
  }
  if (!(file instanceof File)) return fail(400, "Choose a PDF or DOCX file.");
  if (file.size > RESUME_MAX_BYTES) return fail(413, "The file is larger than 2 MB.");

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const analysis = await analyseResume(bytes, skillCatalogue().skills);
    return Response.json(
      {
        kind: analysis.kind,
        candidates: analysis.candidates.map((c) => ({
          slug: c.slug,
          name: c.name,
          category: c.category,
          level: c.level,
          via: c.via,
        })),
        deletedAt: new Date().toISOString(),
      },
      { headers: NO_STORE },
    );
  } catch (err) {
    if (err instanceof ResumeRejected) return fail(422, err.message);
    return fail(500, "Something went wrong reading the file. Nothing was saved.");
  }
}
