import { alertChannels, type Db, users } from "@forkfirst/db";
import { and, eq, isNull } from "drizzle-orm";

/**
 * The account email is a channel once the user proved they own it (the magic link was clicked).
 * It is created already confirmed; no alert ever goes to an address that is not confirmed.
 */
export async function ensureAccountEmailChannel(db: Db, userId: string): Promise<void> {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u?.emailVerified) return;
  await db
    .insert(alertChannels)
    .values({ userId, kind: "email", address: u.email, confirmedAt: u.emailVerified })
    .onConflictDoNothing();
  await db
    .update(alertChannels)
    .set({ confirmedAt: u.emailVerified })
    .where(
      and(
        eq(alertChannels.userId, userId),
        eq(alertChannels.kind, "email"),
        eq(alertChannels.address, u.email),
        isNull(alertChannels.confirmedAt),
      ),
    );
}
