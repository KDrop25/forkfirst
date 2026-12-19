import { alertChannels, type Db } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import { ensureAccountEmailChannel } from "@/lib/channels";
import type { ChannelAvailability } from "./FilterForm";

/** A channel is offered on a filter only when it has at least one confirmed, set-up entry for this user. */
export async function channelAvailability(db: Db, userId: string): Promise<ChannelAvailability> {
  // Written here, not in the layout: Next renders layout and page concurrently, so the page must do its own write first.
  await ensureAccountEmailChannel(db, userId);
  const rows = await db.select().from(alertChannels).where(eq(alertChannels.userId, userId));
  const ok = (kind: string) => rows.some((r) => r.kind === kind && r.confirmedAt !== null);
  return { email: ok("email"), telegram: ok("telegram"), push: ok("push") };
}
